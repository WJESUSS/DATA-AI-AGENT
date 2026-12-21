import { Pool } from 'pg';
import { runMigrations } from './migrations.ts';
import {
  DEFAULT_WORKSPACE_ID,
  HealthStatus,
  MetadataRecord,
  MetadataStore,
  assertSafeSegment,
} from './types.ts';

interface AppRecordRow {
  workspace_id: string;
  namespace: string;
  record_id: string;
  payload: unknown;
  created_at: Date;
  updated_at: Date;
}

function mapRow<T>(row: AppRecordRow): MetadataRecord<T> {
  return {
    workspaceId: row.workspace_id,
    namespace: row.namespace,
    id: row.record_id,
    payload: row.payload as T,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Metadados em PostgreSQL/Supabase, com migrações versionadas.
 * Todas as consultas são parametrizadas e isoladas por workspace.
 */
export class PostgresMetadataStore implements MetadataStore {
  readonly backend = 'postgresql';
  private readonly pool: Pool;
  private initialized: Promise<void> | null = null;
  private readonly ownsPool: boolean;

  constructor(
    connectionString: string,
    options: {
      max?: number;
      ssl?: boolean;
      sslRejectUnauthorized?: boolean;
      sslCa?: string;
      pool?: Pool;
    } = {}
  ) {
    this.ownsPool = !options.pool;
    this.pool =
      options.pool ??
      new Pool({
        connectionString,
        max: options.max ?? 5,
        ssl: options.ssl
          ? {
              rejectUnauthorized: options.sslRejectUnauthorized ?? true,
              ...(options.sslCa ? { ca: options.sslCa } : {}),
            }
          : undefined,
      });
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      this.initialized = runMigrations(this.pool).then(() => undefined);
    }
    return this.initialized;
  }

  private validate(namespace: string, id: string, workspaceId: string): void {
    assertSafeSegment(workspaceId, 'workspace');
    assertSafeSegment(namespace, 'namespace');
    assertSafeSegment(id, 'registro');
  }

  async get<T>(
    namespace: string,
    id: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T> | null> {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query<AppRecordRow>(
      `SELECT workspace_id, namespace, record_id, payload, created_at, updated_at
         FROM app_records
        WHERE workspace_id = $1 AND namespace = $2 AND record_id = $3`,
      [workspaceId, namespace, id]
    );
    return result.rows[0] ? mapRow<T>(result.rows[0]) : null;
  }

  async set<T>(
    namespace: string,
    id: string,
    payload: T,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T>> {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query<AppRecordRow>(
      `INSERT INTO app_records (workspace_id, namespace, record_id, payload)
            VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (workspace_id, namespace, record_id)
       DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()
         RETURNING workspace_id, namespace, record_id, payload, created_at, updated_at`,
      [workspaceId, namespace, id, JSON.stringify(payload)]
    );
    return mapRow<T>(result.rows[0]);
  }

  async list<T>(
    namespace: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<MetadataRecord<T>[]> {
    assertSafeSegment(workspaceId, 'workspace');
    assertSafeSegment(namespace, 'namespace');
    await this.ensureInitialized();
    const result = await this.pool.query<AppRecordRow>(
      `SELECT workspace_id, namespace, record_id, payload, created_at, updated_at
         FROM app_records
        WHERE workspace_id = $1 AND namespace = $2
        ORDER BY updated_at DESC`,
      [workspaceId, namespace]
    );
    return result.rows.map((row) => mapRow<T>(row));
  }

  async delete(
    namespace: string,
    id: string,
    workspaceId: string = DEFAULT_WORKSPACE_ID
  ): Promise<boolean> {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query(
      'DELETE FROM app_records WHERE workspace_id = $1 AND namespace = $2 AND record_id = $3',
      [workspaceId, namespace, id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async healthCheck(): Promise<HealthStatus> {
    try {
      await this.ensureInitialized();
      await this.pool.query('SELECT 1');
      return { ok: true, backend: this.backend };
    } catch (err) {
      return {
        ok: false,
        backend: this.backend,
        detail: err instanceof Error ? err.message : 'Falha ao conectar ao PostgreSQL.',
      };
    }
  }

  async close(): Promise<void> {
    if (this.ownsPool) await this.pool.end();
  }
}
