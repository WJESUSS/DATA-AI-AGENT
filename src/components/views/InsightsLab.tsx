import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BadgeCheck,
  FlaskConical,
  Lightbulb,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  BiConfig,
  BiDecompositionResponse,
  BiFilters,
  BiInsightsResponse,
  BiOverviewResponse,
  BiScenarioResponse,
} from '../../types/platform';
import { fetchBiDecomposition, fetchBiInsights, runBiScenarios } from '../../services/biApi';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';
import { Button, ErrorBanner, Panel } from '../ui/Primitives';

interface InsightsLabProps {
  datasetId: string;
  overview: BiOverviewResponse | null;
  filters: BiFilters;
  config: BiConfig;
  onAskQuestion: (question: string) => void;
}

const SEVERITY_STYLES: Record<string, string> = {
  positive: 'border-status-success/40 bg-status-success/5',
  attention: 'border-status-warning/40 bg-status-warning/5',
  info: 'border-brand-blue/30 bg-brand-blue/5',
};

const SEVERITY_DOT: Record<string, string> = {
  positive: 'text-status-success',
  attention: 'text-status-warning',
  info: 'text-brand-blue',
};

function pct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')}%`;
}

export const InsightsLab: React.FC<InsightsLabProps> = ({
  datasetId,
  overview,
  filters,
  config,
  onAskQuestion,
}) => {
  const { pushToast } = usePlatform();

  const [targetPeriod, setTargetPeriod] = useState('');
  const [comparisonPeriod, setComparisonPeriod] = useState('');
  const [dimension, setDimension] = useState('');

  const [decompLoading, setDecompLoading] = useState(false);
  const [decompError, setDecompError] = useState<string | null>(null);
  const [decomposition, setDecomposition] = useState<BiDecompositionResponse | null>(null);

  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [insights, setInsights] = useState<BiInsightsResponse | null>(null);
  const [insightsMeta, setInsightsMeta] = useState<{ cached: boolean; generatedAt: string } | null>(null);

  const [quantityCol, setQuantityCol] = useState('');
  const [clientCol, setClientCol] = useState('');
  const [model, setModel] = useState<'trend' | 'moving_average'>('trend');
  const [pricePct, setPricePct] = useState('10');
  const [clientsLost, setClientsLost] = useState('3');

  const [scenarioLoading, setScenarioLoading] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [scenario, setScenario] = useState<BiScenarioResponse | null>(null);

  const trendLabels = useMemo(
    () => (overview?.charts.trend?.data || []).map((d) => d.label),
    [overview]
  );

  useEffect(() => {
    if (trendLabels.length >= 2) {
      setTargetPeriod((prev) => prev || trendLabels[trendLabels.length - 1]);
      setComparisonPeriod((prev) => prev || trendLabels[trendLabels.length - 2]);
    }
  }, [trendLabels]);

  useEffect(() => {
    if (!dimension && overview?.activeConfig.categoryCol) {
      setDimension(overview.activeConfig.categoryCol);
    }
  }, [overview, dimension]);

  useEffect(() => {
    setDecomposition(null);
    setInsights(null);
    setInsightsMeta(null);
    setScenario(null);
  }, [datasetId]);

  const effectiveConfig = useMemo<BiConfig>(
    () => ({
      metricCol: config.metricCol ?? overview?.activeConfig.metricCol ?? null,
      dateCol: config.dateCol ?? overview?.activeConfig.dateCol ?? null,
      categoryCol: config.categoryCol ?? overview?.activeConfig.categoryCol ?? null,
      regionCol: config.regionCol ?? overview?.activeConfig.regionCol ?? null,
    }),
    [config, overview]
  );

  const periodOptions = overview?.filterOptions.periods || [];

  const handleDecompose = async () => {
    if (!datasetId || !targetPeriod || !comparisonPeriod) {
      setDecompError('Selecione os períodos de comparação e alvo.');
      return;
    }
    setDecompLoading(true);
    setDecompError(null);
    try {
      const res = await fetchBiDecomposition({
        datasetId,
        config: { ...effectiveConfig, dimensionCol: dimension || null, agg: 'sum' },
        filters,
        targetPeriod,
        comparisonPeriod,
      });
      setDecomposition(res);
    } catch (err) {
      setDecompError(err instanceof Error ? err.message : 'Falha ao decompor a variação.');
    } finally {
      setDecompLoading(false);
    }
  };

  const handleInsights = async () => {
    if (!datasetId) return;
    setInsightsLoading(true);
    setInsightsError(null);
    try {
      const res = await fetchBiInsights({ datasetId, config: effectiveConfig, filters });
      setInsights(res.insights);
      setInsightsMeta({ cached: res.cached, generatedAt: res.generatedAt });
    } catch (err) {
      setInsightsError(err instanceof Error ? err.message : 'Falha ao gerar insights.');
    } finally {
      setInsightsLoading(false);
    }
  };

  const handleScenario = async () => {
    if (!datasetId) return;
    const scenarios: { type: 'price_change' | 'top_clients_loss'; pct?: number; count?: number }[] = [];
    const price = Number(pricePct);
    if (pricePct.trim() !== '' && Number.isFinite(price)) {
      scenarios.push({ type: 'price_change', pct: price });
    }
    const lost = Number(clientsLost);
    if (clientsLost.trim() !== '' && Number.isFinite(lost) && lost >= 1) {
      scenarios.push({ type: 'top_clients_loss', count: Math.round(lost) });
    }
    if (scenarios.length === 0) {
      setScenarioError('Informe ao menos uma premissa (variação de preço ou clientes perdidos).');
      return;
    }
    setScenarioLoading(true);
    setScenarioError(null);
    try {
      const res = await runBiScenarios({
        datasetId,
        config: {
          ...effectiveConfig,
          quantityCol: quantityCol || null,
          clientCol: clientCol || null,
          model,
          agg: 'sum',
        },
        filters,
        scenarios,
      });
      setScenario(res);
      pushToast({ type: 'info', title: 'Cenário calculado', message: 'Resultados são estimativas de modelo com incerteza.' });
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : 'Falha ao simular cenários.');
    } finally {
      setScenarioLoading(false);
    }
  };

  const waterfallMax = useMemo(() => {
    if (!decomposition) return 1;
    return Math.max(1, ...decomposition.waterfall.map((w) => Math.abs(w.value ?? 0)));
  }, [decomposition]);

  return (
    <div className="space-y-4">
      {/* Insights proativos */}
      <Panel className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-status-warning" />
            <div>
              <h3 className="text-sm font-bold text-ink">Insights proativos</h3>
              <p className="text-xs text-ink-muted">
                Bateria determinística sobre a base real: variação, outliers, concentração, qualidade, correlação e sazonalidade.
              </p>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={handleInsights} disabled={!datasetId || insightsLoading}>
            {insightsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{insights ? 'Recalcular' : 'Gerar insights'}</span>
          </Button>
        </div>

        {insightsError && <ErrorBanner message={insightsError} onDismiss={() => setInsightsError(null)} />}

        {insightsMeta && (
          <p className="text-[11px] text-ink-subtle">
            {insightsMeta.cached ? 'Resultado do cache (mesma base e filtros)' : 'Calculado agora'} ·{' '}
            {new Date(insightsMeta.generatedAt).toLocaleString('pt-BR')}
          </p>
        )}

        {insights && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {insights.insights.map((insight) => (
                <div
                  key={insight.id}
                  className={`rounded-xl border p-3.5 space-y-1.5 ${SEVERITY_STYLES[insight.severity] || SEVERITY_STYLES.info}`}
                >
                  <div className="flex items-center gap-2">
                    <BadgeCheck className={`w-3.5 h-3.5 shrink-0 ${SEVERITY_DOT[insight.severity] || SEVERITY_DOT.info}`} />
                    <p className="text-xs font-semibold text-ink">{insight.title}</p>
                  </div>
                  <p className="text-xs text-ink-muted leading-relaxed">{insight.statement}</p>
                  <p className="text-[10px] text-ink-subtle font-mono">evidência: {insight.evidence.method}</p>
                </div>
              ))}
            </div>

            {insights.suggestedQuestions.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink">Perguntas sugeridas (ancoradas no schema real)</p>
                <div className="flex flex-wrap gap-2">
                  {insights.suggestedQuestions.map((q) => (
                    <button
                      key={q.question}
                      type="button"
                      onClick={() => onAskQuestion(q.question)}
                      className="text-left text-xs px-3 py-1.5 rounded-lg border border-line bg-surface-inset text-ink-muted hover:text-ink hover:border-brand-blue/40 transition-colors cursor-pointer"
                      title={`Colunas: ${q.anchors.columns.join(', ') || '—'}`}
                    >
                      {q.question}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {insights.limitations.length > 0 && (
              <ul className="space-y-1 text-[11px] text-ink-subtle list-disc pl-4">
                {insights.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-ink-subtle">{insights.narrativeNote}</p>
          </>
        )}
      </Panel>

      {/* Causa raiz */}
      <Panel className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-brand-blue" />
          <div>
            <h3 className="text-sm font-bold text-ink">Por que variou? (causa raiz)</h3>
            <p className="text-xs text-ink-muted">
              Decomposição aritmética da variação entre dois períodos. Associação, não prova de causalidade.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Período de comparação</label>
            <select
              value={comparisonPeriod}
              onChange={(e) => setComparisonPeriod(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="">Selecione</option>
              {periodOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Período alvo</label>
            <select
              value={targetPeriod}
              onChange={(e) => setTargetPeriod(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="">Selecione</option>
              {periodOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Dimensão</label>
            <select
              value={dimension}
              onChange={(e) => setDimension(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="">Melhor dimensão automática</option>
              {(overview?.schema.categoricalColumns || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <Button size="sm" onClick={handleDecompose} disabled={!datasetId || decompLoading} className="w-full">
              {decompLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Decompor variação</span>
            </Button>
          </div>
        </div>

        {decompError && <ErrorBanner message={decompError} onDismiss={() => setDecompError(null)} />}

        {decomposition && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-ink-muted">
                {decomposition.comparisonPeriod} → {decomposition.targetPeriod} ·{' '}
                <strong className="text-ink">{decomposition.aggregationLabel}</strong>
              </span>
              <span className={`font-mono font-semibold inline-flex items-center ${(decomposition.delta ?? 0) >= 0 ? 'text-status-success' : 'text-brand-purple'}`}>
                {(decomposition.delta ?? 0) >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                {formatCompactNumber(decomposition.delta ?? 0)} ({pct(decomposition.deltaPct)})
              </span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] ${decomposition.closure.closes ? 'border-status-success/40 text-status-success' : 'border-status-warning/40 text-status-warning'}`}>
                fechamento: resíduo {decomposition.closure.residual ?? 0} · {decomposition.closure.closes ? 'exato' : 'verificar'}
              </span>
            </div>

            {/* cascata */}
            <div className="space-y-1.5">
              {decomposition.waterfall.map((step, idx) => {
                const width = Math.min(100, (Math.abs(step.value ?? 0) / waterfallMax) * 100);
                const color =
                  step.type === 'total'
                    ? 'bg-brand-blue/70'
                    : (step.value ?? 0) >= 0
                      ? 'bg-status-success/70'
                      : 'bg-brand-purple/70';
                return (
                  <div key={`${step.label}-${idx}`} className="flex items-center gap-2 text-[11px]">
                    <span className="w-40 truncate text-ink-muted" title={step.label}>{step.label}</span>
                    <div className="flex-1 h-3 rounded bg-surface-inset overflow-hidden">
                      <div className={`h-full rounded ${color}`} style={{ width: `${width}%` }} />
                    </div>
                    <span className="w-24 text-right font-mono text-ink tabular-nums">
                      {step.value !== null && step.value !== undefined ? formatCompactNumber(step.value) : '—'}
                    </span>
                    <span className="w-24 text-right font-mono text-ink-subtle tabular-nums">
                      {step.type === 'total' ? 'total' : `= ${formatCompactNumber(step.end ?? 0)}`}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-ink-subtle border-b border-line">
                    {decomposition.table.columns.map((c) => <th key={c} className="py-1.5 pr-3 font-medium whitespace-nowrap">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {decomposition.table.rows.map((row, i) => (
                    <tr key={i} className="border-b border-line/50">
                      {row.map((cell, j) => (
                        <td key={j} className="py-1.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">
                          {typeof cell === 'number' ? formatNumber(cell) : cell ?? '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {decomposition.dimensionSummaries.length > 1 && (
              <div className="text-[11px] text-ink-muted space-y-1">
                <p className="font-semibold text-ink">Ranking de dimensões (concentração da variação)</p>
                {decomposition.dimensionSummaries.slice(0, 5).map((d) => (
                  <p key={d.dimension}>
                    {d.dimension}: topo <strong className="text-ink">{d.topContributor?.label ?? '—'}</strong>{' '}
                    ({formatCompactNumber(d.topContributor?.delta ?? 0)}) · concentração {d.concentrationPct ?? 0}%
                  </p>
                ))}
              </div>
            )}

            {decomposition.skippedDimensions.length > 0 && (
              <p className="text-[11px] text-ink-subtle">
                Não analisadas: {decomposition.skippedDimensions.map((d) => `${d.dimension} (${d.reason})`).join('; ')}.
              </p>
            )}

            <ul className="space-y-1 text-[11px] text-ink-subtle list-disc pl-4">
              {decomposition.caveats.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </div>
        )}
      </Panel>

      {/* Cenários */}
      <Panel className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-brand-purple" />
          <div>
            <h3 className="text-sm font-bold text-ink">Cenários (what-if)</h3>
            <p className="text-xs text-ink-muted">
              Premissas explícitas sobre um modelo ajustado ao histórico, com intervalo de incerteza e erro de validação.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Preço (%)</label>
            <input
              value={pricePct}
              onChange={(e) => setPricePct(e.target.value)}
              inputMode="decimal"
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            />
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Clientes perdidos (top N)</label>
            <input
              value={clientsLost}
              onChange={(e) => setClientsLost(e.target.value)}
              inputMode="numeric"
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            />
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Coluna de quantidade</label>
            <select
              value={quantityCol}
              onChange={(e) => setQuantityCol(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="">Nenhuma</option>
              {(overview?.schema.numericColumns || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Coluna de cliente</label>
            <select
              value={clientCol}
              onChange={(e) => setClientCol(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="">Detectar automaticamente</option>
              {(overview?.schema.categoricalColumns || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Modelo base</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value as 'trend' | 'moving_average')}
              className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink"
            >
              <option value="trend">Tendência linear</option>
              <option value="moving_average">Média móvel (3)</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button size="sm" onClick={handleScenario} disabled={!datasetId || scenarioLoading} className="w-full">
              {scenarioLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />}
              <span>Simular</span>
            </Button>
          </div>
        </div>

        {scenarioError && <ErrorBanner message={scenarioError} onDismiss={() => setScenarioError(null)} />}

        {scenario && (
          <div className="space-y-3">
            <p className="text-[11px] text-ink-subtle">
              Modelo: {scenario.model.explanation} · períodos: {scenario.model.periodsUsed} ·{' '}
              σ resíduos: {formatCompactNumber(scenario.model.residualSigma ?? 0)} · backtest:{' '}
              {scenario.backtest.mapePct !== null && scenario.backtest.mapePct !== undefined
                ? `MAPE ${scenario.backtest.mapePct}%`
                : scenario.backtest.note || 'não aplicável'}
            </p>

            {scenario.scenarios.map((s) => (
              <div key={s.id} className="rounded-xl border border-line p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-semibold text-ink">{s.label || s.type}</p>
                  {s.available ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full border border-brand-blue/40 text-brand-blue">
                      estimativa
                    </span>
                  ) : (
                    <span className="text-[10px] px-2 py-0.5 rounded-full border border-status-warning/40 text-status-warning inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> indisponível
                    </span>
                  )}
                </div>

                {!s.available && <p className="text-xs text-ink-muted">{s.reason}</p>}

                {s.available && s.simulatedScenario && s.baseScenario && (
                  <>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-lg bg-surface-inset p-2.5">
                        <p className="text-[10px] text-ink-subtle">Cenário base</p>
                        <p className="font-mono font-semibold text-ink">
                          {formatCompactNumber(s.baseScenario.value ?? 0)}
                        </p>
                        <p className="text-[10px] text-ink-subtle font-mono">
                          IC 95% aprox.: [{formatCompactNumber(s.baseScenario.interval95Approx[0] ?? 0)};{' '}
                          {formatCompactNumber(s.baseScenario.interval95Approx[1] ?? 0)}]
                        </p>
                      </div>
                      <div className="rounded-lg bg-surface-inset p-2.5">
                        <p className="text-[10px] text-ink-subtle">Cenário simulado</p>
                        <p className="font-mono font-semibold text-ink">
                          {formatCompactNumber(s.simulatedScenario.value ?? 0)}{' '}
                          <span className={(s.simulatedScenario.delta ?? 0) >= 0 ? 'text-status-success' : 'text-brand-purple'}>
                            ({pct(s.simulatedScenario.deltaPct)})
                          </span>
                        </p>
                        <p className="text-[10px] text-ink-subtle font-mono">
                          IC 95% aprox.: [{formatCompactNumber(s.simulatedScenario.interval95Approx[0] ?? 0)};{' '}
                          {formatCompactNumber(s.simulatedScenario.interval95Approx[1] ?? 0)}]
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {(s.assumptions || []).map((a) => (
                        <p key={a.name} className="text-[11px] text-ink-muted">
                          <span className="font-medium text-ink">{a.name}:</span>{' '}
                          {Array.isArray(a.value) ? a.value.join(', ') : String(a.value ?? '—')}{' '}
                          <span className={`ml-1 text-[10px] px-1.5 py-0.5 rounded border ${a.source === 'estimated' ? 'border-brand-blue/40 text-brand-blue' : 'border-status-warning/40 text-status-warning'}`}>
                            {a.source === 'estimated' ? 'estimado dos dados' : a.source === 'user_premise' ? 'premissa do usuário' : 'informado'}
                          </span>
                          {a.sharePct !== undefined && a.sharePct !== null && ` · participação ${a.sharePct}%`}
                        </p>
                      ))}
                    </div>

                    {(s.warnings || []).length > 0 && (
                      <ul className="space-y-1 text-[11px] text-status-warning list-disc pl-4">
                        {(s.warnings || []).map((w) => <li key={w}>{w}</li>)}
                      </ul>
                    )}
                  </>
                )}
              </div>
            ))}

            <p className="text-[11px] text-ink-subtle">{scenario.estimateNote}</p>
          </div>
        )}
      </Panel>
    </div>
  );
};
