import fs from 'node:fs/promises';
import path from 'node:path';
import { HealthStatus, ObjectStorage, assertSafeObjectKey } from './types.ts';

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** Armazenamento de objetos em disco (desenvolvimento/fallback). */
export class LocalObjectStorage implements ObjectStorage {
  readonly backend = 'local_fs';

  constructor(private readonly rootDir: string) {}

  private objectPath(key: string): string {
    const safeKey = assertSafeObjectKey(key);
    const target = path.resolve(this.rootDir, safeKey);
    const root = path.resolve(this.rootDir);
    if (!target.startsWith(root + path.sep)) {
      throw new Error('Acesso negado ao objeto.');
    }
    return target;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.objectPath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.objectPath(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<boolean> {
    try {
      await fs.unlink(this.objectPath(key));
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw err;
    }
  }

  async list(prefix = ''): Promise<string[]> {
    const root = path.resolve(this.rootDir);
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
    const start = cleanPrefix ? path.resolve(root, assertSafeObjectKey(cleanPrefix)) : root;
    if (!start.startsWith(root)) throw new Error('Acesso negado ao prefixo de objetos.');
    const found: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw err;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else found.push(path.relative(root, full).split(path.sep).join('/'));
      }
    };
    await walk(start);
    const filter = cleanPrefix ? `${cleanPrefix}/` : '';
    return found.filter((key) => key.startsWith(filter)).sort();
  }

  async healthCheck(): Promise<HealthStatus> {
    try {
      await fs.mkdir(this.rootDir, { recursive: true });
      await fs.access(this.rootDir);
      return { ok: true, backend: this.backend, detail: this.rootDir };
    } catch (err) {
      return {
        ok: false,
        backend: this.backend,
        detail: err instanceof Error ? err.message : 'Diretório inacessível.',
      };
    }
  }
}

export interface SupabaseStorageConfig {
  url: string;
  serviceRoleKey: string;
  bucket: string;
}

/** Storage do Supabase via API REST (service role fica apenas no servidor). */
export class SupabaseObjectStorage implements ObjectStorage {
  readonly backend = 'supabase_storage';

  constructor(
    private readonly config: SupabaseStorageConfig,
    private readonly fetchImpl: FetchLike = fetch
  ) {}

  private baseUrl(): string {
    return this.config.url.replace(/\/$/, '');
  }

  private objectUrl(key: string): string {
    const encoded = assertSafeObjectKey(key)
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${this.baseUrl()}/storage/v1/object/${encodeURIComponent(this.config.bucket)}/${encoded}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: this.config.serviceRoleKey,
      Authorization: `Bearer ${this.config.serviceRoleKey}`,
      ...extra,
    };
  }

  async put(key: string, data: Buffer, contentType = 'application/octet-stream'): Promise<void> {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': contentType, 'x-upsert': 'true' }),
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      throw new Error(`Falha ao enviar objeto ao Supabase Storage (HTTP ${res.status}).`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Falha ao ler objeto do Supabase Storage (HTTP ${res.status}).`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<boolean> {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: 'DELETE',
      headers: this.headers(),
    });
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new Error(`Falha ao remover objeto do Supabase Storage (HTTP ${res.status}).`);
    }
    return true;
  }

  async list(prefix = ''): Promise<string[]> {
    const clean = prefix.replace(/^\/+|\/+$/g, '');
    if (clean) assertSafeObjectKey(clean);
    const found: string[] = [];
    const visit = async (folder: string): Promise<void> => {
      let offset = 0;
      for (;;) {
        const res = await this.fetchImpl(
          `${this.baseUrl()}/storage/v1/object/list/${encodeURIComponent(this.config.bucket)}`,
          {
            method: 'POST',
            headers: this.headers({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              prefix: folder ? `${folder}/` : '',
              limit: 100,
              offset,
              sortBy: { column: 'name', order: 'asc' },
            }),
          }
        );
        if (!res.ok) {
          throw new Error(`Falha ao listar objetos no Supabase Storage (HTTP ${res.status}).`);
        }
        const items = (await res.json()) as { name: string; id: string | null }[];
        for (const item of items) {
          const full = folder ? `${folder}/${item.name}` : item.name;
          if (item.id === null) await visit(full);
          else found.push(full);
        }
        if (items.length < 100) break;
        offset += 100;
      }
    };
    await visit(clean);
    return found.sort();
  }

  async healthCheck(): Promise<HealthStatus> {
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl()}/storage/v1/bucket/${encodeURIComponent(this.config.bucket)}`,
        { method: 'GET', headers: this.headers() }
      );      if (!res.ok) {
        return {
          ok: false,
          backend: this.backend,
          detail: `Bucket inacessível (HTTP ${res.status}).`,
        };
      }
      return { ok: true, backend: this.backend, detail: this.config.bucket };
    } catch (err) {
      return {
        ok: false,
        backend: this.backend,
        detail: err instanceof Error ? err.message : 'Falha de rede.',
      };
    }
  }
}
