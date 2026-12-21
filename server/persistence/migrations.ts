import { Pool, PoolClient } from 'pg';

export interface Migration {
  id: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '001_app_records',
    sql: `
      CREATE TABLE IF NOT EXISTS app_records (
        workspace_id TEXT NOT NULL,
        namespace    TEXT NOT NULL,
        record_id    TEXT NOT NULL,
        payload      JSONB NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (workspace_id, namespace, record_id)
      );
      CREATE INDEX IF NOT EXISTS app_records_lookup
        ON app_records (workspace_id, namespace, updated_at DESC);
    `,
  },
  {
    id: '002_audit_log',
    sql: `
      CREATE TABLE IF NOT EXISTS audit_log (
        id           BIGSERIAL PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        actor        TEXT NOT NULL,
        action       TEXT NOT NULL,
        resource     TEXT NOT NULL,
        metadata     JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS audit_log_workspace_idx
        ON audit_log (workspace_id, created_at DESC);
    `,
  },
];

type Queryable = Pick<Pool | PoolClient, 'query'>;

/**
 * Aplica migrações em ordem, de forma idempotente e transacional.
 * Retorna os IDs efetivamente aplicados nesta execução.
 */
export async function runMigrations(
  db: Queryable,
  migrations: Migration[] = MIGRATIONS
): Promise<string[]> {
  await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())'
  );
  const appliedResult = await db.query<{ id: string }>('SELECT id FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map((row) => row.id));
  const appliedNow: string[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    await db.query('BEGIN');
    try {
      await db.query(migration.sql);
      await db.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
      await db.query('COMMIT');
      appliedNow.push(migration.id);
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }
  }
  return appliedNow;
}
