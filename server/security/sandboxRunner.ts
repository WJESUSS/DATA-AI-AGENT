import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface SandboxCommand {
  command: string;
  args: string[];
}

export interface SandboxMountConfig {
  scriptPath: string;
  csvPath?: string;
  pythonExecutable: string;
  pythonPrefix: string;
  extraReadOnlyPaths?: string[];
}

const BASE_RO_PATHS = ['/usr', '/usr/local', '/lib', '/lib64', '/bin', '/sbin'];

export const SANDBOX_SCRIPT_DEST = '/sandbox/python_sandbox.py';
export const SANDBOX_CSV_DEST = '/data/current.csv';

/**
 * Executa uma sonda real: criar namespaces pode estar bloqueado mesmo com o
 * binário presente (ex.: seccomp do container). Só retorna true se funcionar.
 */
export function detectBubblewrap(): boolean {
  try {
    const probe = execFileSync(
      'bwrap',
      [
        '--unshare-all',
        '--die-with-parent',
        '--ro-bind',
        '/',
        '/',
        '--proc',
        '/proc',
        '--dev',
        '/dev',
        '--tmpfs',
        '/tmp',
        'true',
      ],
      { timeout: 5_000, stdio: 'ignore' }
    );
    void probe;
    return true;
  } catch {
    return false;
  }
}

export function detectPythonRuntime(): { executable: string; prefix: string } {
  try {
    const executable = execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], {
      encoding: 'utf-8',
      timeout: 5_000,
    }).trim();
    const prefix = execFileSync('python3', ['-c', 'import sys; print(sys.prefix)'], {
      encoding: 'utf-8',
      timeout: 5_000,
    }).trim();
    return { executable: executable || 'python3', prefix };
  } catch {
    return { executable: 'python3', prefix: '' };
  }
}

/**
 * Monta o comando bubblewrap com o mínimo necessário:
 * somente bibliotecas do runtime, o script e a base CSV são visíveis (read-only).
 * Nenhum diretório do projeto (com .env) é montado.
 */
export function buildSandboxCommand(config: SandboxMountConfig): SandboxCommand {
  const mounts: string[] = [];
  const addMount = (target: string) => {
    if (!target || !fs.existsSync(target)) return;
    if (mounts.includes(target)) return;
    mounts.push(target);
  };

  for (const base of BASE_RO_PATHS) addMount(base);
  addMount(config.pythonPrefix);
  addMount(path.dirname(config.pythonExecutable));
  for (const extra of config.extraReadOnlyPaths ?? []) addMount(extra);

  const args = ['--unshare-all', '--die-with-parent', '--new-session'];
  for (const mount of mounts) {
    args.push('--ro-bind', mount, mount);
  }
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--chdir', '/tmp');

  // Script e CSV vão para destinos fixos fora de /tmp, evitando serem
  // encobertos pelo tmpfs. O payload é reescrito pelo servidor para o destino.
  // O diretório python/ é montado inteiro porque o sandbox importa módulos
  // auxiliares (sandbox_guard.py) que ficam ao lado do script.
  args.push('--dir', '/sandbox', '--dir', '/data');
  if (fs.existsSync(path.dirname(config.scriptPath))) {
    args.push('--ro-bind', path.dirname(config.scriptPath), '/sandbox');
  }
  if (config.csvPath && fs.existsSync(config.csvPath)) {
    args.push('--ro-bind', config.csvPath, SANDBOX_CSV_DEST);
  }
  args.push(config.pythonExecutable, SANDBOX_SCRIPT_DEST);

  return { command: 'bwrap', args };
}
