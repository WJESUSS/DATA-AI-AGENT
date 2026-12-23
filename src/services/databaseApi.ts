import {
  DatabaseSchemaInfo,
  DbConnectionPermissions,
  DbEngineType,
  DbSslMode,
  ExplainedSqlResult,
  GeneratedSqlResult,
  PublicDbConnection,
  SqlHistoryRecord,
  SqlValidationResult,
} from '../types/platform';

import { auth } from './firebase';
import { parseApiJson } from './apiResponse';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { ...BASE_HEADERS };
  try {
    const token = await user.getIdToken();
    return token ? { ...BASE_HEADERS, Authorization: `Bearer ${token}` } : { ...BASE_HEADERS };
  } catch {
    return { ...BASE_HEADERS };
  }
}

export interface CreateDbConnectionInput {
  name: string;
  engine?: DbEngineType;
  uri?: string;
  host?: string;
  port?: number;
  database?: string;
  schema?: string;
  username?: string;
  password?: string;
  sslMode?: DbSslMode;
  testOnSave?: boolean;
  permissions?: Partial<DbConnectionPermissions>;
  allowedTables?: string[];
}

export async function listDbConnections(): Promise<PublicDbConnection[]> {
  const res = await fetch('/api/db/connections', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    connections?: PublicDbConnection[];
  }>(res, 'Erro ao carregar conexões de banco de dados.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao carregar conexões de banco de dados.');
  }
  return data.connections || [];
}

export async function createDbConnection(
  input: CreateDbConnectionInput
): Promise<PublicDbConnection> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/db/connections', {
    method: 'POST',
    credentials: 'include',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseApiJson<{
    ok: boolean;
    connection?: PublicDbConnection;
  }>(res, 'Erro ao cadastrar conexão.');
  if (!res.ok || !data.ok || !data.connection) {
    throw new Error(data.error || 'Erro ao cadastrar conexão.');
  }
  return data.connection;
}

export async function testDbConnection(id: string): Promise<{
  connection: PublicDbConnection;
  latencyMs?: number;
  tableCount?: number;
  version?: string;
}> {
  const res = await fetch(`/api/db/connections/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    connection?: PublicDbConnection;
    latencyMs?: number;
    tableCount?: number;
    version?: string;
  }>(res, 'Falha ao testar conexão com o banco.');
  if (!res.ok || !data.ok || !data.connection) {
    throw new Error(data.error || 'Falha ao testar conexão com o banco.');
  }
  return {
    connection: data.connection,
    latencyMs: data.latencyMs,
    tableCount: data.tableCount,
    version: data.version,
  };
}

export async function updateDbConnectionPermissions(
  id: string,
  payload: {
    allowedTables?: string[];
    permissions?: Partial<DbConnectionPermissions>;
  }
): Promise<PublicDbConnection> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/db/connections/${encodeURIComponent(id)}/permissions`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok: boolean;
    connection?: PublicDbConnection;
  }>(res, 'Erro ao salvar permissões.');
  if (!res.ok || !data.ok || !data.connection) {
    throw new Error(data.error || 'Erro ao salvar permissões.');
  }
  return data.connection;
}

export async function deleteDbConnection(id: string): Promise<void> {
  const res = await fetch(`/api/db/connections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean }>(res, 'Erro ao remover conexão.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao remover conexão.');
  }
}

export async function inspectDbSchema(params: {
  sourceType: 'external' | 'dataset';
  sourceId?: string;
  onlyAuthorized?: boolean;
}): Promise<{ schemaInfo: DatabaseSchemaInfo; connection?: PublicDbConnection }> {
  const qs = new URLSearchParams({
    sourceType: params.sourceType,
    ...(params.sourceId ? { sourceId: params.sourceId } : {}),
    ...(params.onlyAuthorized ? { onlyAuthorized: 'true' } : {}),
  });
  const res = await fetch(`/api/db/schema?${qs.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    schemaInfo?: DatabaseSchemaInfo;
    connection?: PublicDbConnection;
  }>(res, 'Erro ao inspecionar estrutura das tabelas.');
  if (!res.ok || !data.ok || !data.schemaInfo) {
    throw new Error(data.error || 'Erro ao inspecionar estrutura das tabelas.');
  }
  return { schemaInfo: data.schemaInfo, connection: data.connection };
}

export async function validateSqlQuery(params: {
  sql: string;
  sourceType: 'external' | 'dataset';
  sourceId?: string;
}): Promise<SqlValidationResult> {
  const res = await fetch('/api/db/sql/validate', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    validation?: SqlValidationResult;
  }>(res, 'Erro ao validar consulta SQL.');
  if (!res.ok || !data.ok || !data.validation) {
    throw new Error(data.error || 'Erro ao validar consulta SQL.');
  }
  return data.validation;
}

export async function executeSqlQuery(params: {
  sql: string;
  sourceType: 'external' | 'dataset';
  sourceId?: string;
  params?: Record<string, string>;
  maxRows?: number;
}): Promise<{ result: SqlHistoryRecord; warnings: string[] }> {
  const res = await fetch('/api/db/sql/execute', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    result?: SqlHistoryRecord;
    warnings?: string[];
    validation?: SqlValidationResult;
  }>(res, 'Falha ao executar consulta SQL.');
  if (!res.ok || !data.ok || !data.result) {
    const err = new Error(data.error || 'Falha ao executar consulta SQL.') as Error & {
      validation?: SqlValidationResult;
      result?: SqlHistoryRecord;
    };
    err.validation = data.validation;
    err.result = data.result;
    throw err;
  }
  return { result: data.result, warnings: data.warnings || [] };
}

export async function generateSqlWithAiApi(params: {
  question: string;
  sourceType: 'external' | 'dataset';
  sourceId?: string;
}): Promise<GeneratedSqlResult> {
  const res = await fetch('/api/db/sql/generate', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    generated?: GeneratedSqlResult;
  }>(res, 'Erro ao gerar SQL com IA.');
  if (!res.ok || !data.ok || !data.generated) {
    throw new Error(data.error || 'Erro ao gerar SQL com IA.');
  }
  return data.generated;
}

export async function explainSqlWithAiApi(params: {
  sql: string;
  sourceType: 'external' | 'dataset';
  sourceId?: string;
}): Promise<{ explanation: ExplainedSqlResult; validation?: SqlValidationResult }> {
  const res = await fetch('/api/db/sql/explain', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    explanation?: ExplainedSqlResult;
    validation?: SqlValidationResult;
  }>(res, 'Erro ao explicar consulta SQL.');
  if (!res.ok || !data.ok || !data.explanation) {
    throw new Error(data.error || 'Erro ao explicar consulta SQL.');
  }
  return { explanation: data.explanation, validation: data.validation };
}

export async function fetchSqlHistory(): Promise<SqlHistoryRecord[]> {
  const res = await fetch('/api/db/sql/history', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    history?: SqlHistoryRecord[];
  }>(res, 'Erro ao carregar histórico SQL.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao carregar histórico SQL.');
  }
  return data.history || [];
}

export async function deleteSqlHistoryItem(id: string): Promise<void> {
  const res = await fetch(`/api/db/sql/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean }>(res, 'Erro ao excluir consulta do histórico.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao excluir consulta do histórico.');
  }
}
