import { MessageFeedback, SqlCorrectionExample } from '../types/platform';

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

export async function fetchFeedback(): Promise<Record<string, MessageFeedback>> {
  const res = await fetch('/api/chat/feedback', {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; feedback: Record<string, MessageFeedback> }>(
    res,
    'Falha ao carregar feedback das respostas.'
  );
  return data.feedback || {};
}

export async function submitFeedback(payload: {
  chatSessionId: string;
  messageId: string;
  rating: 'correct' | 'incorrect';
  note?: string;
  correctedSql?: string;
  datasetId?: string;
}): Promise<{ feedback: MessageFeedback; correction: SqlCorrectionExample | null }> {
  const res = await fetch('/api/chat/feedback', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  return readJson(res, 'Falha ao registrar feedback.');
}

export async function listCorrections(status?: 'pending' | 'approved' | 'rejected'): Promise<SqlCorrectionExample[]> {
  const res = await fetch(`/api/corrections${status ? `?status=${status}` : ''}`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; corrections: SqlCorrectionExample[] }>(
    res,
    'Falha ao listar correções SQL.'
  );
  return data.corrections || [];
}

export async function reviewCorrection(
  id: string,
  decision: 'approve' | 'reject',
  note?: string
): Promise<SqlCorrectionExample> {
  const res = await fetch(`/api/corrections/${encodeURIComponent(id)}/${decision}`, {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify({ note }),
  });
  const data = await readJson<{ ok: true; correction: SqlCorrectionExample }>(
    res,
    'Falha ao revisar correção.'
  );
  return data.correction;
}

export async function exportCorrections(): Promise<{
  question: string;
  correctedSql: string;
  schemaColumns: string[];
  datasetName?: string;
  validated: boolean;
}[]> {
  const res = await fetch('/api/corrections/export', {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; examples: [] }>(res, 'Falha ao exportar correções.');
  return data.examples || [];
}
