import { ExecutiveReportRecord } from '../types/platform';
import { parseApiJson } from './apiResponse';

const HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

export async function listExecutiveReports(): Promise<ExecutiveReportRecord[]> {
  const res = await fetch('/api/reports', {
    method: 'GET',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await parseApiJson<{ ok: boolean; reports?: ExecutiveReportRecord[] }>(
    res,
    'Falha ao carregar histórico de relatórios.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao carregar histórico de relatórios.');
  }
  return data.reports || [];
}

export async function generateExecutiveReport(payload: {
  datasetId: string;
  title: string;
  category: string;
  author: string;
  useAi: boolean;
  extraInstructions?: string;
}): Promise<{ report: ExecutiveReportRecord; reports: ExecutiveReportRecord[] }> {
  const res = await fetch('/api/reports/generate', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok: boolean;
    report?: ExecutiveReportRecord;
    reports?: ExecutiveReportRecord[];
  }>(res, 'Falha ao gerar relatório executivo.');
  if (!res.ok || !data.ok || !data.report) {
    throw new Error(data.error || 'Falha ao gerar relatório executivo.');
  }
  return { report: data.report, reports: data.reports || [] };
}

export async function deleteExecutiveReport(id: string): Promise<ExecutiveReportRecord[]> {
  const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await parseApiJson<{ ok: boolean; reports?: ExecutiveReportRecord[] }>(
    res,
    'Falha ao excluir relatório.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao excluir relatório.');
  }
  return data.reports || [];
}

export async function downloadExecutiveReport(
  report: ExecutiveReportRecord,
  format: 'pdf' | 'xlsx'
): Promise<void> {
  const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}/export?format=${format}`, {
    method: 'GET',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!res.ok) {
    const fallback = `Falha ao exportar relatório em ${format.toUpperCase()}.`;
    const data = await parseApiJson<{ error?: string }>(res, fallback);
    throw new Error(data.error || fallback);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName =
    report.title.toLowerCase().replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 60) ||
    'relatorio';
  a.href = url;
  a.download = `${safeName}.${format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
