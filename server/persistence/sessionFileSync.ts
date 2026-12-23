import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ObjectStorage } from './types.ts';

const CONTENT_TYPES: Record<string, string> = {
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pdf': 'application/pdf',
};

const TEMP_FILE_MARKER = '.tmp-';

function contentTypeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

function isNotFoundError(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

async function writeFileAtomic(target: string, data: Buffer): Promise<void> {
  const dir = path.dirname(target);
  await fsp.mkdir(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(target)}${TEMP_FILE_MARKER}${crypto.randomBytes(6).toString('hex')}`
  );
  try {
    await fsp.writeFile(tempPath, data);
    await fsp.rename(tempPath, target);
  } catch (err) {
    await fsp.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

/**
 * Mantém os arquivos de uma sessão (bases CSV/XLSX e metadados de dataset)
 * espelhados no ObjectStorage. O disco local vira apenas cache de trabalho:
 * no primeiro acesso da sessão os arquivos ausentes são baixados, e ao final
 * de cada requisição de escrita apenas os arquivos alterados são enviados.
 */
export class SessionFileSync {
  private readonly hydrated = new Set<string>();
  private readonly manifest = new Map<string, string>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly rootDir: string;

  constructor(private readonly objects: ObjectStorage, dataRoot: string) {
    this.rootDir = path.resolve(dataRoot);
  }

  private runExclusive(sessionId: string, task: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.queues.set(sessionId, next);
    return next.finally(() => {
      if (this.queues.get(sessionId) === next) {
        this.queues.delete(sessionId);
      }
    });
  }

  private sessionDir(sessionId: string): string {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(sessionId)) {
      throw new Error('Identificador de sessão inválido.');
    }
    const dir = path.resolve(this.rootDir, sessionId);
    if (!dir.startsWith(this.rootDir + path.sep)) {
      throw new Error('Acesso negado ao diretório da sessão.');
    }
    return dir;
  }

  private signature(stat: fs.Stats): string {
    return `${stat.size}:${Math.round(stat.mtimeMs)}`;
  }

  private async tryStatSignature(filePath: string): Promise<string | null> {
    try {
      return this.signature(await fsp.stat(filePath));
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  private async walk(dir: string): Promise<string[]> {
    const files: string[] = [];
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...(await this.walk(full)));
      else if (!entry.name.includes(TEMP_FILE_MARKER)) files.push(full);
    }
    return files;
  }

  hydrateSession(sessionId: string): Promise<void> {
    return this.runExclusive(sessionId, async () => {
      if (this.hydrated.has(sessionId)) return;
      const dir = this.sessionDir(sessionId);
      const keys = await this.objects.list(sessionId);
      for (const key of keys) {
        const relative = key.slice(sessionId.length + 1);
        if (!relative) continue;
        const target = path.join(dir, ...relative.split('/'));
        if (!target.startsWith(dir + path.sep)) continue;
        const existingSig = await this.tryStatSignature(target);
        if (existingSig !== null) {
          this.manifest.set(key, existingSig);
          continue;
        }
        const data = await this.objects.get(key);
        if (!data) continue;
        await writeFileAtomic(target, data);
        const writtenSig = await this.tryStatSignature(target);
        if (writtenSig !== null) this.manifest.set(key, writtenSig);
      }
      this.hydrated.add(sessionId);
    });
  }

  syncSession(sessionId: string): Promise<void> {
    return this.runExclusive(sessionId, async () => {
      const dir = this.sessionDir(sessionId);
      const localFiles = await this.walk(dir);
      const remote = new Set(await this.objects.list(sessionId));
      const present = new Set<string>();

      for (const absolute of localFiles) {
        const relative = path.relative(dir, absolute).split(path.sep).join('/');
        const key = `${sessionId}/${relative}`;
        present.add(key);
        const signature = await this.tryStatSignature(absolute);
        if (signature === null) continue;
        if (this.manifest.get(key) === signature && remote.has(key)) continue;
        const data = await fsp.readFile(absolute);
        await this.objects.put(key, data, contentTypeFor(absolute));
        this.manifest.set(key, signature);
      }

      for (const key of remote) {
        if (!present.has(key)) {
          await this.objects.delete(key);
          this.manifest.delete(key);
        }
      }
    });
  }
}
