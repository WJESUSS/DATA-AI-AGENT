import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type DbEngineType = 'postgresql' | 'supabase';
export type DbPermissionRole = 'viewer' | 'analyst' | 'admin';

export interface DbConnectionPermissions {
  role: DbPermissionRole;
  allowOnlySelect: boolean;
  maxRows: number;
  timeoutSec: number;
  allowAiAccess: boolean;
}

export interface StoredDbConnection {
  id: string;
  sessionId: string;
  name: string;
  engine: DbEngineType;
  host: string;
  port: number;
  database: string;
  schema: string;
  sslMode: 'require' | 'verify-ca' | 'verify-full' | 'prefer' | 'disable';
  /** Credenciais criptografadas com AES-256-GCM; nunca enviadas ao frontend */
  encryptedCredentials: string;
  status: 'connected' | 'error' | 'pending';
  serverVersion?: string;
  tableCount?: number;
  lastChecked?: string;
  lastError?: string;
  allowedTables: string[]; // vazio = todas autorizadas; preenchido = somente listadas
  permissions: DbConnectionPermissions;
  createdAt: string;
  updatedAt: string;
}

/** Versão segura devolvida ao frontend (zero credenciais/senhas/usuários sensíveis) */
export interface PublicDbConnection {
  id: string;
  name: string;
  engine: DbEngineType;
  host: string;
  port: number;
  database: string;
  schema: string;
  sslMode: StoredDbConnection['sslMode'];
  hasCredentials: boolean;
  status: StoredDbConnection['status'];
  serverVersion?: string;
  tableCount?: number;
  lastChecked?: string;
  lastError?: string;
  allowedTables: string[];
  permissions: DbConnectionPermissions;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSqlHistoryEntry {
  id: string;
  title: string;
  sourceType: 'external' | 'dataset';
  sourceId: string;
  sourceName: string;
  dialect: string;
  query: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  truncated?: boolean;
  executionMs: number;
  executedAt: string;
  status: 'success' | 'error';
  errorMessage?: string;
  paramsUsed?: string[];
  aiExplanation?: string;
}

function getEncryptionKey(secret: string): Buffer {
  return crypto.scryptSync(secret, 'data-ai-agent-db-vault-v1', 32);
}

export function encryptCredentials(
  creds: { username: string; password: string },
  secret: string
): string {
  const key = getEncryptionKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const payload = JSON.stringify(creds);
  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptCredentials(
  blob: string,
  secret: string
): { username: string; password: string } {
  const parts = blob.split('.');
  if (parts.length !== 3) {
    throw new Error('Credencial armazenada em formato inválido.');
  }
  const [ivB64, tagB64, encB64] = parts;
  const key = getEncryptionKey(secret);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const enc = Buffer.from(encB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as { username: string; password: string };
}

export function toPublicConnection(conn: StoredDbConnection): PublicDbConnection {
  return {
    id: conn.id,
    name: conn.name,
    engine: conn.engine,
    host: conn.host,
    port: conn.port,
    database: conn.database,
    schema: conn.schema,
    sslMode: conn.sslMode,
    hasCredentials: Boolean(conn.encryptedCredentials),
    status: conn.status,
    serverVersion: conn.serverVersion,
    tableCount: conn.tableCount,
    lastChecked: conn.lastChecked,
    lastError: conn.lastError,
    allowedTables: conn.allowedTables || [],
    permissions: conn.permissions,
    createdAt: conn.createdAt,
    updatedAt: conn.updatedAt,
  };
}

export function parseConnectionUri(uri: string): {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  sslMode: StoredDbConnection['sslMode'];
  engine: DbEngineType;
} {
  let normalized = uri.trim();
  if (normalized.startsWith('postgres://')) {
    normalized = 'postgresql://' + normalized.slice('postgres://'.length);
  }
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'postgresql:') {
    throw new Error('URI inválida. Use o formato postgresql://usuario:senha@host:porta/banco');
  }
  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 5432;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(parsed.username || '');
  const password = decodeURIComponent(parsed.password || '');
  const sslParam = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  const isSupabase = host.toLowerCase().includes('supabase.co') || host.toLowerCase().includes('supabase.com');

  const validSsl: Set<string> = new Set(['require', 'verify-ca', 'verify-full', 'prefer', 'disable']);
  const sslMode = (validSsl.has(sslParam) ? sslParam : 'require') as StoredDbConnection['sslMode'];

  if (!host || !database || !username) {
    throw new Error('A URI precisa conter host, banco de dados e usuário.');
  }

  return {
    host,
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 5432,
    database,
    username,
    password,
    sslMode,
    engine: isSupabase ? 'supabase' : 'postgresql',
  };
}

export function readConnectionsFile(sessionDir: string): StoredDbConnection[] {
  const filePath = path.join(sessionDir, 'db_connections.json');
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as StoredDbConnection[]) : [];
  } catch {
    return [];
  }
}

export function writeConnectionsFile(sessionDir: string, list: StoredDbConnection[]): void {
  const filePath = path.join(sessionDir, 'db_connections.json');
  fs.writeFileSync(filePath, JSON.stringify(list.slice(0, 20), null, 2), 'utf-8');
}

export function readSqlHistoryFile(sessionDir: string): StoredSqlHistoryEntry[] {
  const filePath = path.join(sessionDir, 'sql_history.json');
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as StoredSqlHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function writeSqlHistoryFile(sessionDir: string, list: StoredSqlHistoryEntry[]): void {
  const filePath = path.join(sessionDir, 'sql_history.json');
  fs.writeFileSync(filePath, JSON.stringify(list.slice(0, 50), null, 2), 'utf-8');
}
