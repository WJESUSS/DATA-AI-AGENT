import {
  BiAiRecommendation,
  BiChartPayload,
  BiConfig,
  BiDecompositionResponse,
  BiFilters,
  BiInsightsResponse,
  BiOverviewResponse,
  BiSavedDashboard,
  BiScenarioResponse,
  BiWidgetSpec,
} from '../types/platform';

import { parseApiJson } from './apiResponse';
import { cachedQuery, invalidateQueryCache, stableQueryKey } from './queryCache';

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

export async function fetchBiOverview(params: {
  datasetId: string;
  config?: BiConfig;
  filters?: BiFilters;
  signal?: AbortSignal;
}): Promise<{ datasetId: string; datasetName: string; overview: BiOverviewResponse }> {
  const { signal, ...cacheParams } = params;
  return cachedQuery(
    `bi:overview:${stableQueryKey(cacheParams)}`,
    async () => {
      const res = await fetch('/api/bi/overview', {
        method: 'POST',
        credentials: 'include',
        headers: HEADERS,
        body: JSON.stringify(cacheParams),
        signal,
      });
      return readJson(res, 'Falha ao carregar indicadores do Dashboard Inteligente.');
    },
    120_000
  );
}

export async function fetchBiChart(params: {
  datasetId: string;
  spec: Partial<BiWidgetSpec>;
  filters?: BiFilters;
  signal?: AbortSignal;
}): Promise<BiChartPayload> {
  const { signal, ...cacheParams } = params;
  return cachedQuery(
    `bi:chart:${stableQueryKey(cacheParams)}`,
    async () => {
      const res = await fetch('/api/bi/chart', {
        method: 'POST',
        credentials: 'include',
        headers: HEADERS,
        body: JSON.stringify(cacheParams),
        signal,
      });
      const data = await readJson<{ ok: true; chart: BiChartPayload }>(
        res,
        'Falha ao gerar gráfico com os dados reais.'
      );
      return data.chart;
    },
    120_000
  );
}

export async function fetchBiDecomposition(params: {
  datasetId: string;
  config?: BiConfig;
  filters?: BiFilters;
  targetPeriod: string;
  comparisonPeriod: string;
}): Promise<BiDecompositionResponse> {
  return cachedQuery(
    `bi:decompose:${stableQueryKey(params)}`,
    async () => {
      const res = await fetch('/api/bi/decompose', {
        method: 'POST',
        credentials: 'include',
        headers: HEADERS,
        body: JSON.stringify(params),
      });
      const data = await readJson<{ ok: true; decomposition: BiDecompositionResponse }>(
        res,
        'Falha ao decompor a variação entre períodos.'
      );
      return data.decomposition;
    },
    120_000
  );
}

export async function fetchBiInsights(params: {
  datasetId: string;
  config?: BiConfig;
  filters?: BiFilters;
}): Promise<{ insights: BiInsightsResponse; cached: boolean; generatedAt: string }> {
  return cachedQuery(
    `bi:insights:${stableQueryKey(params)}`,
    async () => {
      const res = await fetch('/api/bi/insights', {
        method: 'POST',
        credentials: 'include',
        headers: HEADERS,
        body: JSON.stringify(params),
      });
      const data = await readJson<{
        ok: true;
        insights: BiInsightsResponse;
        cached: boolean;
        generatedAt: string;
      }>(res, 'Falha ao gerar insights da base.');
      return { insights: data.insights, cached: data.cached, generatedAt: data.generatedAt };
    },
    300_000
  );
}

export async function runBiScenarios(params: {
  datasetId: string;
  config?: BiConfig;
  filters?: BiFilters;
  scenarios: { type: 'price_change' | 'top_clients_loss'; pct?: number; count?: number; elasticity?: number; label?: string }[];
}): Promise<BiScenarioResponse> {
  const res = await fetch('/api/bi/scenario', {
    method: 'POST',
    credentials: 'include',
    headers: HEADERS,
    body: JSON.stringify(params),
  });
  const data = await readJson<{ ok: true; scenario: BiScenarioResponse }>(
    res,
    'Falha ao simular cenários sobre a base.'
  );
  return data.scenario;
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
  return cachedQuery(
    'bi:dashboards',
    async () => {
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
    },
    60_000
  );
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
  const data = await readJson<{ dashboard: BiSavedDashboard; dashboards: BiSavedDashboard[] }>(
    res,
    'Falha ao salvar dashboard personalizado.'
  );
  invalidateQueryCache('bi:dashboards');
  return data;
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
  invalidateQueryCache('bi:dashboards');
  return data.dashboards || [];
}
