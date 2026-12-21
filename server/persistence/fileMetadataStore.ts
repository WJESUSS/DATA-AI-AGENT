import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_WORKSPACE_ID,
  HealthStatus,
  MetadataRecord,
  MetadataStore,
  assertSafeSegment,
} from './types.ts';

/**
 * Metadados em arquivos JSON (desenvolvimento local e fallback).
 * Escritas são atômicas (tmp + rename) e cada workspace tem seu diretório.
 */
export class FileMetadataStore implements MetadataStore {
  readonly backend = 'file';

  constructor(private readonly rootDir: string) {}

  private recordPath(workspaceId: string, namespace: string, id: string): string {
    const ws = assertSafeSegment(workspaceId, 'workspace');
    const ns = assertSafeSegment(namespace, 'namespace');
    const recordId = assertSafeSegment(id, 'registro');
    return path.join(this.rootDir, ws, ns, `${recordId}.json`);
  }

  async get<T>(
    namespace: string,
    id: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T> | null> {
    try {
      const raw = await fs.readFile(this.recordPath(workspaceId, namespace, id), 'utf-8');
      return JSON.parse(raw) as MetadataRecord<T>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async set<T>(
    namespace: string,
    id: string,
    payload: T,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T>> {
    const target = this.recordPath(workspaceId, namespace, id);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const existing = await this.get<T>(namespace, id, workspaceId);
    const now = new Date().toISOString();
    const record: MetadataRecord<T> = {
      workspaceId,
      namespace,
      id,
      payload,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), 'utf-8');
    await fs.rename(tmp, target);
    return record;
  }

  async list<T>(
    namespace: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T>[]> {
    const ws = assertSafeSegment(workspaceId, 'workspace');
    const ns = assertSafeSegment(namespace, 'namespace');
    const dir = path.join(this.rootDir, ws, ns);
    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    const records: MetadataRecord<T>[] = [];
    for (const file of files.filter((name) => name.endsWith('.json'))) {
      const id = file.slice(0, -'.json'.length);
      const record = await this.get<T>(namespace, id, workspaceId);
      if (record) records.push(record);
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async delete(
    namespace: string,
    id: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<boolean> {
    try {
      await fs.unlink(this.recordPath(workspaceId, namespace, id));
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw err;
    }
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

  async close(): Promise<void> {
    // Nada a liberar no armazenamento em arquivos.
  }
}
