import { DEFAULT_WORKSPACE_ID, MetadataStore } from './types.ts';

export const SESSION_NAMESPACES = [
  'chats',
  'traces',
  'python_history',
  'bi_dashboards',
  'reports',
  'connections',
  'sql_history',
  'insights',
  'feedback',
] as const;

export type SessionNamespace = (typeof SESSION_NAMESPACES)[number];

interface SessionEntry {
  values: Map<string, unknown>;
  dirty: Set<string>;
  loaded: boolean;
  loading: Promise<void> | null;
}

/**
 * Cache em memória por sessão, com o MetadataStore como fonte de verdade durável.
 * Mantém as funções síncronas existentes das rotas: hidrata no início da requisição
 * e grava (flush) ao final dela. Nenhum metadado de usuário é gravado em disco local.
 */
export class SessionMetadataCache {
  private readonly sessions = new Map<string, SessionEntry>();

  constructor(
    private readonly store: MetadataStore,
    private readonly workspaceId: string = DEFAULT_WORKSPACE_ID
  ) {}

  private entry(sessionId: string): SessionEntry {
    let entry = this.sessions.get(sessionId);
    if (!entry) {
      entry = { values: new Map(), dirty: new Set(), loaded: false, loading: null };
      this.sessions.set(sessionId, entry);
    }
    return entry;
  }

  async hydrate(sessionId: string): Promise<void> {
    const entry = this.entry(sessionId);
    if (entry.loaded) return;
    if (entry.loading) return entry.loading;
    entry.loading = (async () => {
      for (const namespace of SESSION_NAMESPACES) {
        const record = await this.store.get<unknown>(namespace, sessionId, this.workspaceId);
        if (record) entry.values.set(namespace, record.payload);
      }
      entry.loaded = true;
    })().finally(() => {
      entry.loading = null;
    });
    return entry.loading;
  }

  get<T>(sessionId: string, namespace: SessionNamespace, fallback: T): T {
    const value = this.entry(sessionId).values.get(namespace);
    return (value as T | undefined) ?? fallback;
  }

  set<T>(sessionId: string, namespace: SessionNamespace, value: T): void {
    const entry = this.entry(sessionId);
    entry.values.set(namespace, value);
    entry.dirty.add(namespace);
  }

  async flush(sessionId: string): Promise<void> {
    const entry = this.sessions.get(sessionId);
    if (!entry || entry.dirty.size === 0) return;
    const dirty = [...entry.dirty];
    entry.dirty.clear();
    for (const namespace of dirty) {
      await this.store.set(namespace, sessionId, entry.values.get(namespace) ?? null, this.workspaceId);
    }
  }

  async flushAll(): Promise<void> {
    for (const sessionId of this.sessions.keys()) {
      await this.flush(sessionId);
    }
  }

  invalidate(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

let singleton: SessionMetadataCache | null = null;

export function configureSessionMetadataCache(store: MetadataStore): SessionMetadataCache {
  singleton = new SessionMetadataCache(store);
  return singleton;
}

export function getSessionMetadataCache(): SessionMetadataCache {
  if (!singleton) {
    throw new Error('SessionMetadataCache não foi configurado.');
  }
  return singleton;
}
