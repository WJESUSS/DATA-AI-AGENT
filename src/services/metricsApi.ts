import { MetricDefinitionRecord, MetricMatch } from '../types/platform';

import { parseApiJson } from './apiResponse';

const HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

async function readJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = await parseApiJson<T>(res, fallbackMsg);
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || fallbackMsg);
  }
  return data;
}

export interface MetricInputPayload {
  name: string;
  description?: string;
  formula: string;
  aliases?: string[];
  timeGranularity?: string;
  defaultFilters?: string;
  datasetId?: string;
}

export async function listMetrics(includeArchived = false): Promise<MetricDefinitionRecord[]> {
  const res = await fetch(`/api/metrics${includeArchived ? '?includeArchived=true' : ''}`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; metrics: MetricDefinitionRecord[] }>(
    res,
    'Falha ao listar métricas do glossário.'
  );
  return data.metrics || [];
}

export async function createMetric(payload: MetricInputPayload): Promise<MetricDefinitionRecord> {
  const res = await fetch('/api/metrics', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ ok: true; metric: MetricDefinitionRecord }>(
    res,
    'Falha ao criar métrica.'
  );
  return data.metric;
}

export async function updateMetric(id: string, payload: MetricInputPayload): Promise<MetricDefinitionRecord> {
  const res = await fetch(`/api/metrics/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ ok: true; metric: MetricDefinitionRecord }>(
    res,
    'Falha ao atualizar métrica.'
  );
  return data.metric;
}

export async function archiveMetric(id: string): Promise<MetricDefinitionRecord> {
  const res = await fetch(`/api/metrics/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
  });
  const data = await readJson<{ ok: true; metric: MetricDefinitionRecord }>(
    res,
    'Falha ao arquivar métrica.'
  );
  return data.metric;
}

export async function validateMetric(
  id: string,
  datasetId?: string
): Promise<{
  metricId: string;
  version: number;
  snapshot: { datasetName: string; tableName?: string; columns: string[]; rowCount: number; executedAt: string };
  preview: { columns: string[]; rows: unknown[][]; rowCount: number; truncated: boolean };
}> {
  const res = await fetch(`/api/metrics/${encodeURIComponent(id)}/validate`, {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify({ datasetId }),
  });
  return readJson(res, 'Falha ao validar a fórmula da métrica.');
}

export async function resolveMetrics(question: string): Promise<MetricMatch[]> {
  const res = await fetch('/api/metrics/resolve', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify({ question }),
  });
  const data = await readJson<{ ok: true; matches: MetricMatch[] }>(
    res,
    'Falha ao resolver métricas da pergunta.'
  );
  return data.matches || [];
}
