import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface CacheRow {
  value_json: string;
  expires_at: number;
}

export class SqliteResultCache {
  private db: DatabaseSync | null = null;
  private failed = false;
  private writes = 0;

  constructor(private readonly dbPath: string) {}

  private ensureDb(): DatabaseSync | null {
    if (this.db) return this.db;
    if (this.failed) return null;
    try {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      const db = new DatabaseSync(this.dbPath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS result_cache (
          cache_key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_result_cache_expires ON result_cache(expires_at);
      `);
      this.db = db;
      this.prune();
      return db;
    } catch (err) {
      this.failed = true;
      console.warn('[cache] SQLite indisponível; operando sem cache persistente:', err);
      return null;
    }
  }

  get<T>(key: string): T | null {
    const db = this.ensureDb();
    if (!db) return null;
    try {
      const row = db
        .prepare('SELECT value_json, expires_at FROM result_cache WHERE cache_key = ?')
        .get(key) as CacheRow | undefined;
      if (!row) return null;
      if (Number(row.expires_at) <= Date.now()) {
        db.prepare('DELETE FROM result_cache WHERE cache_key = ?').run(key);
        return null;
      }
      return JSON.parse(String(row.value_json)) as T;
    } catch {
      return null;
    }
  }

  set(key: string, value: unknown, ttlMs: number): void {
    const db = this.ensureDb();
    if (!db) return;
    try {
      const now = Date.now();
      db.prepare(
        `INSERT INTO result_cache (cache_key, value_json, expires_at, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           value_json = excluded.value_json,
           expires_at = excluded.expires_at,
           created_at = excluded.created_at`
      ).run(key, JSON.stringify(value), now + ttlMs, now);
      this.writes += 1;
      if (this.writes % 100 === 0) this.prune();
    } catch (err) {
      console.warn('[cache] Falha ao gravar cache SQLite:', err);
    }
  }

  prune(): void {
    if (!this.db) return;
    try {
      this.db.prepare('DELETE FROM result_cache WHERE expires_at <= ?').run(Date.now());
    } catch {
    }
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
    }
    this.db = null;
  }
}

export function stableCacheStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableCacheStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableCacheStringify(obj[key])}`)
    .join(',')}}`;
}
