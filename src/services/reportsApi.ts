import { ExecutiveReportRecord } from '../types/platform';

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
  const data = (await res.json()) as { ok: boolean; reports?: ExecutiveReportRecord[]; error?: string };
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
  const data = (await res.json()) as {
    ok: boolean;
    report?: ExecutiveReportRecord;
    reports?: ExecutiveReportRecord[];
    error?: string;
  };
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
  const data = (await res.json()) as { ok: boolean; reports?: ExecutiveReportRecord[]; error?: string };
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
    let msg = `Falha ao exportar relatório em ${format.toUpperCase()}.`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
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
