export const DEFAULT_WORKSPACE_ID = 'default';

export interface MetadataRecord<T = unknown> {
  workspaceId: string;
  namespace: string;
  id: string;
  payload: T;
  createdAt: string;
  updatedAt: string;
}

export interface HealthStatus {
  ok: boolean;
  backend: string;
  detail?: string;
}

export interface MetadataStore {
  readonly backend: string;
  get<T>(namespace: string, id: string, workspaceId?: string): Promise<MetadataRecord<T> | null>;
  set<T>(
    namespace: string,
    id: string,
    payload: T,
    workspaceId?: string
  ): Promise<MetadataRecord<T>>;
  list<T>(namespace: string, workspaceId?: string): Promise<MetadataRecord<T>[]>;
  delete(namespace: string, id: string, workspaceId?: string): Promise<boolean>;
  healthCheck(): Promise<HealthStatus>;
  close(): Promise<void>;
}

export interface ObjectStorage {
  readonly backend: string;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<boolean>;
  list(prefix?: string): Promise<string[]>;
  healthCheck(): Promise<HealthStatus>;
}

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]{1,120}$/;

export function assertSafeSegment(value: string, label: string): string {
  if (typeof value !== 'string' || !SAFE_SEGMENT_RE.test(value) || value === '.' || value === '..') {
    throw new Error(`Identificador inválido para ${label}.`);
  }
  return value;
}

export function assertSafeObjectKey(key: string): string {
  const segments = key.split('/');
  if (segments.length === 0 || segments.length > 12) {
    throw new Error('Chave de objeto inválida.');
  }
  for (const segment of segments) assertSafeSegment(segment, 'objeto');
  return segments.join('/');
}
