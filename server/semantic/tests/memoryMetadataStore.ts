import { HealthStatus, MetadataRecord, MetadataStore } from '../../persistence/types.ts';

export class MemoryMetadataStore implements MetadataStore {
  readonly backend = 'memory';
  private readonly data = new Map<string, MetadataRecord<unknown>>();

  private key(namespace: string, id: string, workspaceId: string): string {
    return `${workspaceId}:${namespace}:${id}`;
  }

  async get<T>(namespace: string, id: string, workspaceId = 'default'): Promise<MetadataRecord<T> | null> {
    return (this.data.get(this.key(namespace, id, workspaceId)) as MetadataRecord<T>) ?? null;
  }

  async set<T>(namespace: string, id: string, payload: T, workspaceId = 'default'): Promise<MetadataRecord<T>> {
    const now = new Date().toISOString();
    const record: MetadataRecord<T> = {
      workspaceId,
      namespace,
      id,
      payload,
      createdAt: now,
      updatedAt: now,
    };
    this.data.set(this.key(namespace, id, workspaceId), record);
    return record;
  }

  async list<T>(namespace: string, workspaceId = 'default'): Promise<MetadataRecord<T>[]> {
    return [...this.data.values()].filter(
      (r) => r.namespace === namespace && r.workspaceId === workspaceId
    ) as MetadataRecord<T>[];
  }

  async delete(namespace: string, id: string, workspaceId = 'default'): Promise<boolean> {
    return this.data.delete(this.key(namespace, id, workspaceId));
  }

  async healthCheck(): Promise<HealthStatus> {
    return { ok: true, backend: this.backend };
  }

  async close(): Promise<void> {}
}
