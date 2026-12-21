import {
  BiAiRecommendation,
  BiChartPayload,
  BiConfig,
  BiFilters,
  BiOverviewResponse,
  BiSavedDashboard,
  BiWidgetSpec,
} from '../types/platform';

const HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

async function readJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const text = await res.text();
  let data: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    data = JSON.parse(text || '{}');
  } catch {
    throw new Error(fallbackMsg);
  }
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || fallbackMsg);
  }
  return data;
}

export async function fetchBiOverview(params: {
  datasetId: string;
  config?: BiConfig;
  filters?: BiFilters;
}): Promise<{ datasetId: string; datasetName: string; overview: BiOverviewResponse }> {
  const res = await fetch('/api/bi/overview', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(params),
  });
  return readJson(res, 'Falha ao carregar indicadores do Dashboard Inteligente.');
}

export async function fetchBiChart(params: {
  datasetId: string;
  spec: Partial<BiWidgetSpec>;
  filters?: BiFilters;
}): Promise<BiChartPayload> {
  const res = await fetch('/api/bi/chart', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(params),
  });
  const data = await readJson<{ ok: true; chart: BiChartPayload }>(
    res,
    'Falha ao gerar gráfico com os dados reais.'
  );
  return data.chart;
}

export async function requestAiChart(params: {
  datasetId: string;
  question: string;
  filters?: BiFilters;
}): Promise<{ recommendation: BiAiRecommendation; chart: BiChartPayload }> {
  const res = await fetch('/api/bi/ai-chart', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(params),
  });
  return readJson(res, 'Falha ao recomendar visualização com IA.');
}

export async function listSavedBiDashboards(): Promise<BiSavedDashboard[]> {
  const res = await fetch('/api/bi/dashboards', {
    method: 'GET',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; dashboards: BiSavedDashboard[] }>(
    res,
    'Falha ao listar dashboards personalizados.'
  );
  return data.dashboards || [];
}

export async function saveBiDashboard(payload: {
  id?: string;
  title: string;
  description?: string;
  datasetId: string;
  widgets: BiWidgetSpec[];
}): Promise<{ dashboard: BiSavedDashboard; dashboards: BiSavedDashboard[] }> {
  const res = await fetch('/api/bi/dashboards', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  return readJson(res, 'Falha ao salvar dashboard personalizado.');
}

export async function deleteBiDashboard(id: string): Promise<BiSavedDashboard[]> {
  const res = await fetch(`/api/bi/dashboards/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await readJson<{ ok: true; dashboards: BiSavedDashboard[] }>(
    res,
    'Falha ao excluir dashboard.'
  );
  return data.dashboards || [];
}
