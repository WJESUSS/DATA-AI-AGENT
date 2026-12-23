import fs from 'node:fs/promises';
import { HealthStatus } from './types.ts';

/**
 * Verifica acessibilidade de um diretório local para backends baseados em disco.
 */
export async function checkDirectoryHealth(
  rootDir: string,
  backend: string
): Promise<HealthStatus> {
  try {
    await fs.mkdir(rootDir, { recursive: true });
    await fs.access(rootDir);
    return { ok: true, backend, detail: rootDir };
  } catch (err) {
    return {
      ok: false,
      backend,
      detail: err instanceof Error ? err.message : 'Diretório inacessível.',
    };
  }
}
