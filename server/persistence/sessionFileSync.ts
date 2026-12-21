import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ObjectStorage } from './types.ts';

function contentTypeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.csv':
      return 'text/csv';
    case '.json':
      return 'application/json';
    case '.xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.xls':
      return 'application/vnd.ms-excel';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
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
  private readonly rootDir: string;

  constructor(private readonly objects: ObjectStorage, dataRoot: string) {
    this.rootDir = path.resolve(dataRoot);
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

  private async walk(dir: string): Promise<string[]> {
    const files: string[] = [];
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...(await this.walk(full)));
      else files.push(full);
    }
    return files;
  }

  async hydrateSession(sessionId: string): Promise<void> {
    if (this.hydrated.has(sessionId)) return;
    const dir = this.sessionDir(sessionId);
    const keys = await this.objects.list(sessionId);
    for (const key of keys) {
      const relative = key.slice(sessionId.length + 1);
      if (!relative) continue;
      const target = path.join(dir, ...relative.split('/'));
      if (!target.startsWith(dir + path.sep)) continue;
      if (fs.existsSync(target)) {
        this.manifest.set(key, this.signature(await fsp.stat(target)));
        continue;
      }
      const data = await this.objects.get(key);
      if (!data) continue;
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, data);
      this.manifest.set(key, this.signature(await fsp.stat(target)));
    }
    this.hydrated.add(sessionId);
  }

  async syncSession(sessionId: string): Promise<void> {
    const dir = this.sessionDir(sessionId);
    const localFiles = await this.walk(dir);
    const remote = new Set(await this.objects.list(sessionId));
    const present = new Set<string>();

    for (const absolute of localFiles) {
      const relative = path.relative(dir, absolute).split(path.sep).join('/');
      const key = `${sessionId}/${relative}`;
      present.add(key);
      const stat = await fsp.stat(absolute);
      const signature = this.signature(stat);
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
  }
}
