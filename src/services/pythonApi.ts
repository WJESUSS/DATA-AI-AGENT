import { GeneratedPythonCode, PythonLabRunRecord } from '../types/platform';
import { parseApiJson } from './apiResponse';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

export async function validatePythonCode(code: string): Promise<{
  valid: boolean;
  violations: string[];
}> {
  const res = await fetch('/api/python/validate', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    valid?: boolean;
    violations?: string[];
  }>(res, 'Falha ao validar código Python.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao validar código Python.');
  }
  return { valid: Boolean(data.valid), violations: data.violations || [] };
}

export async function executePythonInSandbox(params: {
  title?: string;
  code: string;
  datasetId?: string;
  timeoutSec?: number;
  aiGenerated?: boolean;
  aiExplanation?: string;
}): Promise<PythonLabRunRecord> {
  const res = await fetch('/api/python/execute', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    run?: PythonLabRunRecord;
  }>(res, 'Falha ao executar código no sandbox Python.');
  if (!res.ok || !data.ok || !data.run) {
    throw new Error(data.error || 'Falha ao executar código no sandbox Python.');
  }
  return data.run;
}

export async function generatePythonCodeWithAi(params: {
  prompt: string;
  datasetId?: string;
}): Promise<GeneratedPythonCode> {
  const res = await fetch('/api/python/generate', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    generated?: GeneratedPythonCode;
  }>(res, 'Falha ao gerar código Python com IA.');
  if (!res.ok || !data.ok || !data.generated) {
    throw new Error(data.error || 'Falha ao gerar código Python com IA.');
  }
  return data.generated;
}

export async function fetchPythonHistory(): Promise<PythonLabRunRecord[]> {
  const res = await fetch('/api/python/history', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    history?: PythonLabRunRecord[];
  }>(res, 'Erro ao carregar histórico Python.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao carregar histórico Python.');
  }
  return data.history || [];
}

export async function deletePythonHistoryItem(id: string): Promise<void> {
  const res = await fetch(`/api/python/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean }>(res, 'Erro ao excluir registro.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Erro ao excluir registro.');
  }
}
