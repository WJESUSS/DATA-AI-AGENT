import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildSandboxCommand,
  detectBubblewrap,
  detectPythonRuntime,
  SANDBOX_CSV_DEST,
  SANDBOX_SCRIPT_DEST,
} from '../sandboxRunner.ts';

function runCommand(
  command: string,
  args: string[],
  stdin: string
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        timeout: 40_000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          PATH: process.env.PATH || '/usr/bin:/bin',
          LC_ALL: 'C.UTF-8',
          LANG: 'C.UTF-8',
          PYTHONDONTWRITEBYTECODE: '1',
          PYTHONNOUSERSITE: '1',
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`${err.message}\n${stderr}`));
          return;
        }
        resolve({ stdout, stderr });
      }
    );
    child.stdin?.write(stdin);
    child.stdin?.end();
  });
}

test('buildSandboxCommand isola namespaces, rede e monta apenas o necessário', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-bwrap-'));
  const csvPath = path.join(dir, 'dados.csv');
  fs.writeFileSync(csvPath, 'a,b\n1,2');
  const scriptPath = path.resolve('python', 'python_sandbox.py');

  const command = buildSandboxCommand({
    scriptPath,
    csvPath,
    pythonExecutable: '/usr/bin/python3',
    pythonPrefix: '/usr',
  });

  assert.equal(command.command, 'bwrap');
  assert.ok(command.args.includes('--unshare-all'));
  assert.ok(command.args.includes('--die-with-parent'));
  assert.ok(command.args.includes('--new-session'));
  assert.ok(command.args.includes(SANDBOX_SCRIPT_DEST));
  assert.ok(command.args.includes(SANDBOX_CSV_DEST));

  const binds = command.args
    .map((arg, index) => (arg === '--ro-bind' ? command.args[index + 1] : null))
    .filter((value): value is string => Boolean(value));
  assert.equal(new Set(binds).size, binds.length, 'não deve haver montagens duplicadas');
  assert.equal(binds.includes(process.cwd()), false, 'raiz do projeto não deve ser montada');

  fs.rmSync(dir, { recursive: true, force: true });
});

test(
  'sandbox Python executa dentro dos namespaces do bubblewrap',
  { skip: !detectBubblewrap() && 'bubblewrap indisponível neste ambiente' },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-bwrap-run-'));
    const csvPath = path.join(dir, 'dados.csv');
    fs.writeFileSync(csvPath, 'produto,valor\na,10\nb,20');

    const runtime = detectPythonRuntime();
    const command = buildSandboxCommand({
      scriptPath: path.resolve('python', 'python_sandbox.py'),
      csvPath,
      pythonExecutable: runtime.executable,
      pythonPrefix: runtime.prefix,
    });

    const output = await runCommand(
      command.command,
      command.args,
      JSON.stringify({
        action: 'execute',
        code: 'result_metric("soma", int(df["valor"].sum()))',
        currentCsv: SANDBOX_CSV_DEST,
        timeoutSec: 5,
      })
    );

    const parsed = JSON.parse(output.stdout) as {
      ok: boolean;
      metrics: { label: string; value: string }[];
      error?: string;
    };
    assert.equal(parsed.ok, true, parsed.error);
    assert.equal(parsed.metrics[0].value, '30');

    fs.rmSync(dir, { recursive: true, force: true });
  }
);
