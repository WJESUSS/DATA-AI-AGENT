import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  LayoutGrid,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  BiAggType,
  BiAiRecommendation,
  BiChartPayload,
  BiChartType,
  BiConfig,
  BiFilters,
  BiOverviewResponse,
  BiSavedDashboard,
  BiWidgetSpec,
} from '../../types/platform';
import {
  deleteBiDashboard,
  fetchBiChart,
  fetchBiOverview,
  listSavedBiDashboards,
  requestAiChart,
  saveBiDashboard,
} from '../../services/biApi';
import {
  BI_CHART_TYPE_LABELS,
  BiChartCard,
} from '../charts/BiChartRenderer';
import { formatCompactNumber, formatNumber, formatRelativeTime, uid } from '../../utils/formatters';
import { Button, ErrorBanner, Modal, Panel, SectionHeader } from '../ui/Primitives';

type BiTab = 'overview' | 'ai' | 'custom';

const AI_QUICK_PROMPTS = [
  'Mostre a evolução temporal do principal indicador',
  'Compare o desempenho entre categorias e regiões',
  'Qual é a distribuição estatística dos valores?',
  'Existe correlação entre as colunas numéricas?',
];

export const DashboardsView: React.FC = () => {
  const { backendDatasets, backendLoading, setActiveRoute, pushToast, logActivity } = usePlatform();

  const [tab, setTab] = useState<BiTab>('overview');
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [showColumnConfig, setShowColumnConfig] = useState(false);

  // Configuração de colunas & modo comparativo
  const [config, setConfig] = useState<BiConfig>({ compareMode: 'category' });
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedRegion, setSelectedRegion] = useState('');

  // Dados reais do motor Python
  const [overview, setOverview] = useState<BiOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Aba IA
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<{
    question: string;
    recommendation: BiAiRecommendation;
    chart: BiChartPayload;
  } | null>(null);

  // Dashboards personalizados salvos no servidor
  const [savedDashboards, setSavedDashboards] = useState<BiSavedDashboard[]>([]);
  const [activeDashId, setActiveDashId] = useState<string>('');
  const [widgetPayloads, setWidgetPayloads] = useState<Record<string, BiChartPayload | { error: string }>>({});
  const [widgetLoading, setWidgetLoading] = useState(false);
  const [pendingDeleteDashId, setPendingDeleteDashId] = useState<string | null>(null);

  // Modais
  const [newDashModalOpen, setNewDashModalOpen] = useState(false);
  const [newDashTitle, setNewDashTitle] = useState('');
  const [newDashDesc, setNewDashDesc] = useState('');
  const [addWidgetModalOpen, setAddWidgetModalOpen] = useState(false);
  const [widgetForm, setWidgetForm] = useState<{
    title: string;
    chartType: BiChartType;
    xCol: string;
    yCol: string;
    seriesCol: string;
    agg: BiAggType;
    limit: number;
  }>({
    title: '',
    chartType: 'bar',
    xCol: '',
    yCol: '',
    seriesCol: '',
    agg: 'sum',
    limit: 10,
  });

  // Seleciona automaticamente a primeira base real importada
  useEffect(() => {
    if (!selectedDatasetId && backendDatasets[0]?.id) {
      setSelectedDatasetId(backendDatasets[0].id);
    } else if (
      selectedDatasetId &&
      backendDatasets.length > 0 &&
      !backendDatasets.some((d) => d.id === selectedDatasetId)
    ) {
      setSelectedDatasetId(backendDatasets[0].id);
    }
  }, [backendDatasets, selectedDatasetId]);

  const activeFilters = useMemo<BiFilters>(() => {
    const f: BiFilters = {
      dateCol: config.dateCol ?? overview?.activeConfig.dateCol,
      categoryCol: config.categoryCol ?? overview?.activeConfig.categoryCol,
      regionCol: config.regionCol ?? overview?.activeConfig.regionCol,
    };
    if (periodFrom) f.periodFrom = periodFrom;
    if (periodTo) f.periodTo = periodTo;
    if (selectedCategory) f.categories = [selectedCategory];
    if (selectedRegion) f.regions = [selectedRegion];
    return f;
  }, [config, overview?.activeConfig, periodFrom, periodTo, selectedCategory, selectedRegion]);

  const loadOverview = useCallback(
    async (dsId: string, cfg: BiConfig, flt: BiFilters) => {
      if (!dsId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchBiOverview({ datasetId: dsId, config: cfg, filters: flt });
        setOverview(res.overview);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao atualizar indicadores reais.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Recarrega visão geral quando muda base, config ou filtros
  useEffect(() => {
    if (!selectedDatasetId) {
      setOverview(null);
      return;
    }
    const flt: BiFilters = {
      dateCol: config.dateCol,
      categoryCol: config.categoryCol,
      regionCol: config.regionCol,
      ...(periodFrom ? { periodFrom } : {}),
      ...(periodTo ? { periodTo } : {}),
      ...(selectedCategory ? { categories: [selectedCategory] } : {}),
      ...(selectedRegion ? { regions: [selectedRegion] } : {}),
    };
    void loadOverview(selectedDatasetId, config, flt);
  }, [selectedDatasetId, config, periodFrom, periodTo, selectedCategory, selectedRegion, loadOverview]);

  // Carrega dashboards personalizados da sessão
  useEffect(() => {
    let mounted = true;
    listSavedBiDashboards()
      .then((list) => {
        if (!mounted) return;
        setSavedDashboards(list);
        if (list[0]) setActiveDashId((prev) => prev || list[0].id);
      })
      .catch(() => {
        // silencioso no carregamento inicial
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeDashboard = useMemo(
    () => savedDashboards.find((d) => d.id === activeDashId) || savedDashboards[0] || null,
    [savedDashboards, activeDashId]
  );

  // Recalcula widgets do dashboard personalizado com dados reais e filtros ativos
  const refreshCustomWidgets = useCallback(
    async (dash: BiSavedDashboard | null, flt: BiFilters) => {
      if (!dash || dash.widgets.length === 0) {
        setWidgetPayloads({});
        return;
      }
      setWidgetLoading(true);
      const next: Record<string, BiChartPayload | { error: string }> = {};
      await Promise.all(
        dash.widgets.map(async (w) => {
          try {
            const payload = await fetchBiChart({
              datasetId: dash.datasetId,
              spec: w,
              filters: dash.datasetId === selectedDatasetId ? flt : {},
            });
            next[w.id] = payload;
          } catch (err) {
            next[w.id] = {
              error: err instanceof Error ? err.message : 'Falha ao calcular widget.',
            };
          }
        })
      );
      setWidgetPayloads(next);
      setWidgetLoading(false);
    },
    [selectedDatasetId]
  );

  useEffect(() => {
    if (tab === 'custom' && activeDashboard) {
      void refreshCustomWidgets(activeDashboard, activeFilters);
    }
  }, [tab, activeDashboard, activeFilters, refreshCustomWidgets]);

  const handleDatasetChange = (nextId: string) => {
    setSelectedDatasetId(nextId);
    setConfig({ compareMode: 'category' });
    setPeriodFrom('');
    setPeriodTo('');
    setSelectedCategory('');
    setSelectedRegion('');
    setAiResult(null);
  };

  const handleClearFilters = () => {
    setPeriodFrom('');
    setPeriodTo('');
    setSelectedCategory('');
    setSelectedRegion('');
  };

  const handleAskAiChart = async (promptOverride?: string) => {
    const q = (promptOverride ?? aiQuestion).trim();
    if (!q || !selectedDatasetId) return;
    if (promptOverride) setAiQuestion(promptOverride);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await requestAiChart({
        datasetId: selectedDatasetId,
        question: q,
        filters: activeFilters,
      });
      setAiResult({
        question: q,
        recommendation: res.recommendation,
        chart: res.chart,
      });
      logActivity({
        type: 'analysis',
        title: `Gráfico IA: ${res.recommendation.title}`,
        description: `${BI_CHART_TYPE_LABELS[res.recommendation.chartType]} escolhido automaticamente`,
        route: 'dashboards',
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha ao escolher gráfico com IA.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateCustomDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDashTitle.trim() || !selectedDatasetId) return;
    try {
      const res = await saveBiDashboard({
        title: newDashTitle.trim(),
        description: newDashDesc.trim(),
        datasetId: selectedDatasetId,
        widgets: [],
      });
      setSavedDashboards(res.dashboards);
      setActiveDashId(res.dashboard.id);
      setNewDashTitle('');
      setNewDashDesc('');
      setNewDashModalOpen(false);
      setTab('custom');
      pushToast({ type: 'success', title: 'Dashboard criado', message: res.dashboard.title });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao criar dashboard',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handlePinAiWidget = async () => {
    if (!aiResult || !selectedDatasetId) return;
    const newWidget: BiWidgetSpec = {
      id: uid('wdg'),
      title: aiResult.recommendation.title,
      chartType: aiResult.recommendation.chartType,
      xCol: aiResult.recommendation.xCol,
      yCol: aiResult.recommendation.yCol,
      seriesCol: aiResult.recommendation.seriesCol,
      agg: aiResult.recommendation.agg,
      limit: aiResult.recommendation.limit,
      aiRationale: aiResult.recommendation.rationale,
      question: aiResult.question,
    };

    try {
      const targetDash =
        activeDashboard && activeDashboard.datasetId === selectedDatasetId ? activeDashboard : null;
      const res = await saveBiDashboard({
        id: targetDash?.id,
        title: targetDash?.title || 'Meu Painel Inteligente',
        description: targetDash?.description || 'Widgets selecionados com apoio da IA.',
        datasetId: selectedDatasetId,
        widgets: targetDash ? [...targetDash.widgets, newWidget] : [newWidget],
      });
      setSavedDashboards(res.dashboards);
      setActiveDashId(res.dashboard.id);
      pushToast({
        type: 'success',
        title: 'Widget adicionado',
        message: `${newWidget.title} fixado em "${res.dashboard.title}".`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao fixar widget',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleAddManualWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDashboard) return;
    const widget: BiWidgetSpec = {
      id: uid('wdg'),
      title: widgetForm.title.trim() || `${BI_CHART_TYPE_LABELS[widgetForm.chartType]} personalizado`,
      chartType: widgetForm.chartType,
      xCol: widgetForm.xCol || undefined,
      yCol: widgetForm.yCol || undefined,
      seriesCol: widgetForm.seriesCol || undefined,
      agg: widgetForm.agg,
      limit: widgetForm.limit,
    };
    try {
      const res = await saveBiDashboard({
        id: activeDashboard.id,
        title: activeDashboard.title,
        description: activeDashboard.description,
        datasetId: activeDashboard.datasetId,
        widgets: [...activeDashboard.widgets, widget],
      });
      setSavedDashboards(res.dashboards);
      setAddWidgetModalOpen(false);
      setWidgetForm((prev) => ({ ...prev, title: '' }));
      pushToast({ type: 'success', title: 'Gráfico adicionado ao painel' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao adicionar gráfico',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRemoveWidget = async (widgetId: string) => {
    if (!activeDashboard) return;
    try {
      const res = await saveBiDashboard({
        id: activeDashboard.id,
        title: activeDashboard.title,
        description: activeDashboard.description,
        datasetId: activeDashboard.datasetId,
        widgets: activeDashboard.widgets.filter((w) => w.id !== widgetId),
      });
      setSavedDashboards(res.dashboards);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao remover widget',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDeleteDashboard = async (id: string) => {
    try {
      const next = await deleteBiDashboard(id);
      setSavedDashboards(next);
      setPendingDeleteDashId(null);
      if (activeDashId === id) {
        setActiveDashId(next[0]?.id || '');
      }
      pushToast({ type: 'info', title: 'Dashboard removido' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao excluir dashboard',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleExportedToast = (format: 'png' | 'svg' | 'csv', title: string) => {
    pushToast({
      type: 'success',
      title: `Gráfico exportado (${format.toUpperCase()})`,
      message: title,
    });
  };

  const hasActiveFilters = Boolean(periodFrom || periodTo || selectedCategory || selectedRegion);

  // Estado vazio honesto quando não há base real processada
  if (!backendLoading && backendDatasets.length === 0) {
    return (
      <div className="space-y-6">
        <SectionHeader
          title="Dashboard Inteligente"
          description="Business Intelligence dinâmico conectado exclusivamente às bases reais importadas e processadas em Python/Pandas."
        />
        <Panel className="p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#00E5FF]/10 border border-[#00E5FF]/25 flex items-center justify-center mx-auto">
            <LayoutGrid className="w-6 h-6 text-[#00E5FF]" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-base font-semibold text-white">Nenhuma base processada disponível</h3>
            <p className="text-sm text-[#A0A5B0]">
              Importe um arquivo CSV, XLSX ou XLS para gerar indicadores, tendências, anomalias e os 8 tipos de gráficos com dados reais — sem valores fictícios.
            </p>
          </div>
          <Button size="sm" onClick={() => setActiveRoute('import')}>
            <Upload className="w-4 h-4" />
            <span>Importar dados</span>
          </Button>
        </Panel>
      </div>
    );
  }

  const allCols = overview?.schema.allColumns || [];
  const numCols = overview?.schema.numericColumns || [];
  const dateCols = overview?.schema.dateColumns || [];
  const catCols = overview?.schema.categoricalColumns || [];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Dashboard Inteligente"
        description="Indicadores dinâmicos, anomalias, comparativos e gráficos exportáveis calculados em tempo real via Python/Pandas/SciPy."
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (tab === 'custom' && activeDashboard) {
                  void refreshCustomWidgets(activeDashboard, activeFilters);
                } else {
                  void loadOverview(selectedDatasetId, config, activeFilters);
                }
              }}
              disabled={!selectedDatasetId || loading || widgetLoading}
            >
              <RefreshCw className={`w-4 h-4 ${loading || widgetLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </Button>
            <Button
              size="sm"
              onClick={() => setNewDashModalOpen(true)}
              disabled={!selectedDatasetId}
            >
              <Plus className="w-4 h-4" />
              <span>Novo painel</span>
            </Button>
          </div>
        }
      />

      {/* Navegação por abas + Seletor de base */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] w-fit overflow-x-auto max-w-full">
          {([
            { id: 'overview', label: 'Visão inteligente' },
            { id: 'ai', label: 'Gráfico com IA' },
            { id: 'custom', label: `Personalizados (${savedDashboards.length})` },
          ] as { id: BiTab; label: string }[]).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                tab === item.id ? 'bg-[#1C2030] text-white' : 'text-[#A0A5B0] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedDatasetId}
            onChange={(e) => handleDatasetChange(e.target.value)}
            aria-label="Base de dados ativa"
            className="h-9 px-3 rounded-lg bg-[#11131C] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] max-w-[260px]"
          >
            {backendDatasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.profile.rowCount.toLocaleString('pt-BR')} reg.)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowColumnConfig((v) => !v)}
            className={`h-9 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              showColumnConfig
                ? 'bg-[#00E5FF]/10 border-[#00E5FF]/40 text-white'
                : 'bg-[#11131C] border-white/[0.1] text-[#A0A5B0] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Mapear colunas</span>
          </button>
        </div>
      </div>

      {/* Painel de filtros dinâmicos */}
      <Panel className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] text-[#7C8292] mb-1">Período inicial</label>
            <select
              value={periodFrom}
              onChange={(e) => setPeriodFrom(e.target.value)}
              disabled={!overview || overview.filterOptions.periods.length === 0}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] disabled:opacity-45"
            >
              <option value="">
                {overview?.filterOptions.periods.length ? 'Início da base' : 'Sem coluna de data'}
              </option>
              {overview?.filterOptions.periods.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#7C8292] mb-1">Período final</label>
            <select
              value={periodTo}
              onChange={(e) => setPeriodTo(e.target.value)}
              disabled={!overview || overview.filterOptions.periods.length === 0}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] disabled:opacity-45"
            >
              <option value="">
                {overview?.filterOptions.periods.length ? 'Final da base' : 'Sem coluna de data'}
              </option>
              {overview?.filterOptions.periods.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#7C8292] mb-1">
              Categoria {overview?.activeConfig.categoryCol ? `(${overview.activeConfig.categoryCol})` : ''}
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              disabled={!overview || overview.filterOptions.categories.length === 0}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] disabled:opacity-45"
            >
              <option value="">
                {overview?.filterOptions.categories.length ? 'Todas as categorias' : 'Sem coluna categórica'}
              </option>
              {overview?.filterOptions.categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#7C8292] mb-1">
              Região {overview?.activeConfig.regionCol ? `(${overview.activeConfig.regionCol})` : ''}
            </label>
            <select
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              disabled={!overview || overview.filterOptions.regions.length === 0}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] disabled:opacity-45"
            >
              <option value="">
                {overview?.filterOptions.regions.length ? 'Todas as regiões' : 'Sem coluna de região'}
              </option>
              {overview?.filterOptions.regions.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#7C8292] mb-1">Comparar resultados</label>
            <select
              value={config.compareMode || 'category'}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  compareMode: e.target.value as 'category' | 'region' | 'period',
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF]"
            >
              <option value="category">Por categoria</option>
              <option value="region">Por região</option>
              <option value="period">Por período</option>
            </select>
          </div>
        </div>

        {showColumnConfig && overview && (
          <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[#A0A5B0] mb-1">Coluna de faturamento / métrica</label>
              <select
                value={config.metricCol ?? overview.activeConfig.metricCol ?? ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, metricCol: e.target.value || null }))}
                className="w-full h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Contagem de registros</option>
                {numCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A0A5B0] mb-1">Coluna de data / período</label>
              <select
                value={config.dateCol ?? overview.activeConfig.dateCol ?? ''}
                onChange={(e) => {
                  setPeriodFrom('');
                  setPeriodTo('');
                  setConfig((prev) => ({ ...prev, dateCol: e.target.value || null }));
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Nenhuma</option>
                {dateCols.map((c) => <option key={c} value={c}>{c}</option>)}
                {allCols.filter((c) => !dateCols.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A0A5B0] mb-1">Coluna de categoria</label>
              <select
                value={config.categoryCol ?? overview.activeConfig.categoryCol ?? ''}
                onChange={(e) => {
                  setSelectedCategory('');
                  setConfig((prev) => ({ ...prev, categoryCol: e.target.value || null }));
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Nenhuma</option>
                {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A0A5B0] mb-1">Coluna de região</label>
              <select
                value={config.regionCol ?? overview.activeConfig.regionCol ?? ''}
                onChange={(e) => {
                  setSelectedRegion('');
                  setConfig((prev) => ({ ...prev, regionCol: e.target.value || null }));
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Nenhuma</option>
                {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        )}

        {hasActiveFilters && (
          <div className="flex items-center justify-between text-xs text-[#A0A5B0] pt-2 border-t border-white/[0.06]">
            <span>
              Filtros ativos · exibindo{' '}
              <strong className="text-white tabular-nums">
                {overview?.kpis.filteredRows.toLocaleString('pt-BR') ?? '—'}
              </strong>{' '}
              de{' '}
              <span className="tabular-nums">
                {overview?.kpis.totalRows.toLocaleString('pt-BR') ?? '—'}
              </span>{' '}
              registros
            </span>
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-[#00E5FF] hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        )}
      </Panel>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* ================= ABA 1: VISÃO INTELIGENTE ================= */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* KPIs dinâmicos reais */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="rounded-xl bg-[#11131C] border border-white/[0.08] p-4">
              <p className="text-xs text-[#A0A5B0]">
                {overview?.kpis.isRevenueMetric ? 'Faturamento total' : 'Soma da métrica'}
              </p>
              <p className="mt-2 font-display text-2xl font-semibold text-white tabular-nums truncate">
                {loading && !overview
                  ? '—'
                  : overview?.kpis.metricSum !== null && overview?.kpis.metricSum !== undefined
                    ? formatCompactNumber(overview.kpis.metricSum)
                    : '—'}
              </p>
              <p className="mt-1 text-[11px] text-[#6E7484] tabular-nums truncate">
                {overview?.kpis.metricColumn
                  ? `${overview.kpis.metricColumn} · média ${formatCompactNumber(overview.kpis.metricAvg ?? 0)}`
                  : 'Sem coluna numérica'}
              </p>
            </div>

            <div className="rounded-xl bg-[#11131C] border border-white/[0.08] p-4">
              <p className="text-xs text-[#A0A5B0]">Registros processados</p>
              <p className="mt-2 font-display text-2xl font-semibold text-white tabular-nums">
                {overview ? overview.kpis.filteredRows.toLocaleString('pt-BR') : '—'}
              </p>
              <p className="mt-1 text-[11px] text-[#6E7484] tabular-nums">
                {overview
                  ? `${allCols.length} colunas · total ${overview.kpis.totalRows.toLocaleString('pt-BR')}`
                  : 'Aguardando cálculo'}
              </p>
            </div>

            <div className="rounded-xl bg-[#11131C] border border-white/[0.08] p-4">
              <p className="text-xs text-[#A0A5B0]">Tendência</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-display text-2xl font-semibold text-white capitalize truncate">
                  {overview?.kpis.trend.available ? overview.kpis.trend.direction : 'N/D'}
                </span>
                {overview?.kpis.trend.available &&
                  typeof overview.kpis.trend.growthPct === 'number' && (
                    <span
                      className={`text-xs font-mono tabular-nums inline-flex items-center ${
                        overview.kpis.trend.growthPct >= 0 ? 'text-[#00E5FF]' : 'text-[#A78BFA]'
                      }`}
                    >
                      {overview.kpis.trend.growthPct >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {Math.abs(overview.kpis.trend.growthPct).toFixed(1).replace('.', ',')}%
                    </span>
                  )}
              </div>
              <p className="mt-1 text-[11px] text-[#6E7484] truncate">
                {overview?.kpis.trend.peakPeriod
                  ? `Pico: ${overview.kpis.trend.peakPeriod.label}`
                  : 'Requer coluna de data'}
              </p>
            </div>

            <div className="rounded-xl bg-[#11131C] border border-white/[0.08] p-4">
              <p className="text-xs text-[#A0A5B0]">Melhor desempenho</p>
              <p className="mt-2 font-display text-xl font-semibold text-white truncate">
                {overview?.kpis.topPerformer?.name || '—'}
              </p>
              <p className="mt-1 text-[11px] text-[#6E7484] tabular-nums truncate">
                {overview?.kpis.topPerformer
                  ? `${formatCompactNumber(overview.kpis.topPerformer.value)} · ${overview.kpis.topPerformer.sharePct ?? 0}%`
                  : 'Sem dimensão categórica'}
              </p>
            </div>

            <div className="rounded-xl bg-[#11131C] border border-white/[0.08] p-4">
              <p className="text-xs text-[#A0A5B0]">Anomalias detectadas</p>
              <p className="mt-2 font-display text-2xl font-semibold text-white tabular-nums">
                {overview ? overview.kpis.anomaliesCount.toLocaleString('pt-BR') : '—'}
              </p>
              <p className="mt-1 text-[11px] text-[#6E7484] tabular-nums">
                {overview?.anomalies.available
                  ? `IQR · ${overview.kpis.zScoreAnomaliesCount} com Z-score > 3`
                  : 'Requer ≥ 4 valores numéricos'}
              </p>
            </div>
          </div>

          {loading && !overview ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#A0A5B0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#00E5FF]" />
              <span>Processando indicadores e gráficos reais em Python...</span>
            </div>
          ) : overview ? (
            <>
              {/* Linha 1: Tendência (Linhas) + Comparativo */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {overview.charts.trend ? (
                  <BiChartCard
                    chart={overview.charts.trend}
                    subtitle={
                      overview.kpis.trend.peakPeriod
                        ? `Pico em ${overview.kpis.trend.peakPeriod.label} (${formatCompactNumber(overview.kpis.trend.peakPeriod.primary)})`
                        : undefined
                    }
                    onExported={handleExportedToast}
                  />
                ) : (
                  overview.charts.categoryBar && (
                    <BiChartCard
                      chart={overview.charts.categoryBar}
                      subtitle="Sem coluna temporal detectada — exibindo ranking por categoria"
                      onExported={handleExportedToast}
                    />
                  )
                )}

                {overview.charts.comparison && (
                  <BiChartCard
                    chart={overview.charts.comparison}
                    subtitle={`Comparação ativa: ${
                      config.compareMode === 'region'
                        ? 'por região'
                        : config.compareMode === 'period'
                          ? 'por período'
                          : 'por categoria'
                    }`}
                    onExported={handleExportedToast}
                  />
                )}
              </div>

              {/* Linha 2: Desempenho (Barras) + Participação (Pizza) */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {overview.charts.categoryBar && (
                  <BiChartCard
                    chart={overview.charts.categoryBar}
                    subtitle={`Ranking real por ${overview.activeConfig.categoryCol || 'categoria'}`}
                    onExported={handleExportedToast}
                  />
                )}
                {overview.charts.regionPie ? (
                  <BiChartCard
                    chart={overview.charts.regionPie}
                    subtitle={`Participação por ${overview.activeConfig.regionCol || 'região'}`}
                    onExported={handleExportedToast}
                  />
                ) : (
                  overview.charts.area && (
                    <BiChartCard
                      chart={overview.charts.area}
                      subtitle="Evolução acumulada ao longo do período"
                      onExported={handleExportedToast}
                    />
                  )
                )}
              </div>

              {/* Linha 3: Distribuição (Histograma) + Dispersão */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {overview.charts.histogram && (
                  <BiChartCard
                    chart={overview.charts.histogram}
                    subtitle="Frequência em intervalos calculados via NumPy"
                    onExported={handleExportedToast}
                  />
                )}
                {overview.charts.scatter && (
                  <BiChartCard
                    chart={overview.charts.scatter}
                    subtitle="Relação entre duas variáveis numéricas reais"
                    onExported={handleExportedToast}
                  />
                )}
              </div>

              {/* Linha 4: Mapa de calor + Área acumulada */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {overview.charts.heatmap && (
                  <BiChartCard
                    chart={overview.charts.heatmap}
                    subtitle={
                      overview.charts.heatmap.heatmap?.isCorrelation
                        ? 'Correlação linear de Pearson entre colunas numéricas'
                        : 'Intensidade cruzada calculada sobre os dados filtrados'
                    }
                    onExported={handleExportedToast}
                  />
                )}
                {overview.charts.area && overview.charts.regionPie && (
                  <BiChartCard
                    chart={overview.charts.area}
                    subtitle="Curva acumulada dos períodos filtrados"
                    onExported={handleExportedToast}
                  />
                )}
              </div>

              {/* Anomalias reais detectadas */}
              {overview.anomalies.available && (
                <Panel className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#A78BFA]" />
                      <h3 className="text-sm font-semibold text-white">
                        Anomalias detectadas em {overview.anomalies.column}
                      </h3>
                    </div>
                    <p className="text-xs text-[#A0A5B0] tabular-nums">
                      Faixa esperada (IQR):{' '}
                      {overview.anomalies.bounds
                        ? `${formatNumber(overview.anomalies.bounds[0] ?? 0)} a ${formatNumber(overview.anomalies.bounds[1] ?? 0)}`
                        : '—'}
                    </p>
                  </div>

                  {overview.anomalies.samples.length === 0 ? (
                    <p className="text-xs text-[#A0A5B0]">
                      Nenhum valor fora da faixa esperada (IQR) foi identificado com os filtros atuais.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[#7C8292] border-b border-white/[0.06]">
                            <th className="py-2 pr-3 font-medium">Registro</th>
                            <th className="py-2 pr-3 font-medium">Referência</th>
                            <th className="py-2 pr-3 font-medium">Data</th>
                            <th className="py-2 pr-3 font-medium text-right">Valor</th>
                            <th className="py-2 pr-3 font-medium text-right">Z-score</th>
                            <th className="py-2 font-medium">Desvio</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                          {overview.anomalies.samples.map((s, idx) => (
                            <tr key={idx} className="hover:bg-white/[0.02]">
                              <td className="py-2 pr-3 font-mono text-[#A0A5B0] tabular-nums">
                                #{s.rowIndex}
                              </td>
                              <td className="py-2 pr-3 text-white">{s.label}</td>
                              <td className="py-2 pr-3 text-[#A0A5B0] tabular-nums">
                                {s.date || '—'}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono text-white tabular-nums">
                                {formatNumber(s.value)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono text-[#00E5FF] tabular-nums">
                                {s.zScore.toFixed(2).replace('.', ',')}
                              </td>
                              <td className="py-2 text-[#A78BFA] capitalize">
                                {s.direction} do limite
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* ================= ABA 2: GRÁFICO COM IA ================= */}
      {tab === 'ai' && (
        <div className="space-y-5">
          <Panel className="p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">Escolha automática do gráfico pela IA</h3>
              <p className="text-xs text-[#A0A5B0]">
                Faça uma pergunta sobre a base ativa. A IA analisa as colunas reais e seleciona o formato ideal entre barras, linhas, pizza, dispersão, histograma, área, mapa de calor e comparativo.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAiChart();
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Ex.: Compare o faturamento mensal por região e destaque tendências"
                className="flex-1 h-10 px-3.5 rounded-lg bg-[#0A0B10] border border-white/[0.12] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF]"
              />
              <Button type="submit" size="sm" disabled={aiLoading || !aiQuestion.trim()}>
                {aiLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>Gerar visualização</span>
              </Button>
            </form>

            <div className="flex flex-wrap gap-2">
              {AI_QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void handleAskAiChart(q)}
                  disabled={aiLoading}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0D0F17] border border-white/[0.08] text-xs text-[#A0A5B0] hover:text-white hover:border-[#00E5FF]/40 cursor-pointer transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </Panel>

          {aiError && <ErrorBanner message={aiError} onDismiss={() => setAiError(null)} />}

          {aiResult && (
            <div className="space-y-3">
              <BiChartCard
                chart={aiResult.chart}
                height={320}
                subtitle={`Pergunta: "${aiResult.question}"`}
                onExported={handleExportedToast}
                headerAction={
                  <button
                    type="button"
                    onClick={() => void handlePinAiWidget()}
                    className="h-7 px-2.5 rounded-md bg-[#00E5FF]/12 border border-[#00E5FF]/35 text-[#00E5FF] hover:bg-[#00E5FF]/20 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    <Pin className="w-3 h-3" />
                    <span className="hidden sm:inline">Fixar</span>
                  </button>
                }
                footer={
                  <div className="pt-3 border-t border-white/[0.06] space-y-1 text-xs">
                    <p className="text-[#C6CBD6]">
                      <span className="text-[#00E5FF] font-medium">
                        Motivo da escolha ({BI_CHART_TYPE_LABELS[aiResult.recommendation.chartType]}):
                      </span>{' '}
                      {aiResult.recommendation.rationale}
                    </p>
                    {aiResult.recommendation.warning && (
                      <p className="text-[#A78BFA]">{aiResult.recommendation.warning}</p>
                    )}
                  </div>
                }
              />
            </div>
          )}
        </div>
      )}

      {/* ================= ABA 3: DASHBOARDS PERSONALIZADOS ================= */}
      {tab === 'custom' && (
        <div className="space-y-5">
          {savedDashboards.length === 0 ? (
            <Panel className="p-8 text-center space-y-3">
              <h3 className="text-sm font-semibold text-white">Nenhum dashboard personalizado ainda</h3>
              <p className="text-xs text-[#A0A5B0] max-w-md mx-auto">
                Crie um painel para combinar qualquer um dos 8 tipos de gráficos sobre suas bases reais, ou fixe gráficos recomendados na aba Gráfico com IA.
              </p>
              <Button size="sm" onClick={() => setNewDashModalOpen(true)}>
                <Plus className="w-4 h-4" />
                <span>Criar primeiro painel</span>
              </Button>
            </Panel>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {savedDashboards.map((d) => {
                  const selected = d.id === activeDashboard?.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setActiveDashId(d.id);
                        setPendingDeleteDashId(null);
                      }}
                      className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#141724] border-[#00E5FF]/45'
                          : 'bg-[#11131C] border-white/[0.08] hover:border-white/[0.18]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#7C8292]">
                        <span className="truncate">{d.datasetName}</span>
                        <span className="tabular-nums shrink-0">{d.widgets.length} gráficos</span>
                      </div>
                      <h4 className="mt-1.5 text-sm font-semibold text-white truncate">{d.title}</h4>
                      <p className="mt-1 text-[11px] text-[#6E7484]">
                        Atualizado {formatRelativeTime(d.updatedAt)}
                      </p>
                    </button>
                  );
                })}
              </div>

              {activeDashboard && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-white">{activeDashboard.title}</h3>
                      <p className="text-xs text-[#A0A5B0]">
                        {activeDashboard.description || `Vinculado à base ${activeDashboard.datasetName}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button size="sm" onClick={() => setAddWidgetModalOpen(true)}>
                        <Plus className="w-4 h-4" />
                        <span>Adicionar gráfico</span>
                      </Button>
                      {pendingDeleteDashId === activeDashboard.id ? (
                        <div className="flex items-center gap-1.5 text-xs">
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => void handleDeleteDashboard(activeDashboard.id)}
                          >
                            Confirmar exclusão
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setPendingDeleteDashId(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPendingDeleteDashId(activeDashboard.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Excluir painel</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  {activeDashboard.widgets.length === 0 ? (
                    <Panel className="p-8 text-center text-xs text-[#A0A5B0]">
                      Este painel ainda não possui gráficos. Clique em <strong className="text-white">Adicionar gráfico</strong> ou fixe uma visualização da aba <strong className="text-white">Gráfico com IA</strong>.
                    </Panel>
                  ) : widgetLoading ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#A0A5B0]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#00E5FF]" />
                      <span>Atualizando widgets com os dados reais...</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                      {activeDashboard.widgets.map((w) => {
                        const res = widgetPayloads[w.id];
                        if (res && 'error' in res) {
                          return (
                            <Panel key={w.id} className="p-4 space-y-2">
                              <div className="flex items-center justify-between">
                                <h4 className="text-sm font-semibold text-white">{w.title}</h4>
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveWidget(w.id)}
                                  className="text-[#7C8292] hover:text-white cursor-pointer"
                                  title="Remover widget"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                              <ErrorBanner message={res.error} />
                            </Panel>
                          );
                        }
                        if (!res) return null;
                        return (
                          <BiChartCard
                            key={w.id}
                            chart={res}
                            onExported={handleExportedToast}
                            subtitle={w.question ? `Pergunta: "${w.question}"` : undefined}
                            headerAction={
                              <button
                                type="button"
                                onClick={() => void handleRemoveWidget(w.id)}
                                className="h-7 w-7 rounded-md border border-white/[0.08] text-[#7C8292] hover:text-white hover:border-white/[0.2] inline-flex items-center justify-center cursor-pointer"
                                title="Remover gráfico do painel"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            }
                            footer={
                              w.aiRationale ? (
                                <p className="pt-2 border-t border-white/[0.06] text-[11px] text-[#A0A5B0]">
                                  {w.aiRationale}
                                </p>
                              ) : undefined
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Modal: Novo dashboard personalizado */}
      <Modal
        open={newDashModalOpen}
        onClose={() => setNewDashModalOpen(false)}
        title="Novo dashboard personalizado"
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setNewDashModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleCreateCustomDashboard}>
              Criar painel
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateCustomDashboard} className="space-y-4">
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Título do painel</label>
            <input
              value={newDashTitle}
              onChange={(e) => setNewDashTitle(e.target.value)}
              placeholder="Ex.: Acompanhamento Comercial Regional"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Descrição (opcional)</label>
            <input
              value={newDashDesc}
              onChange={(e) => setNewDashDesc(e.target.value)}
              placeholder="Objetivo ou métricas acompanhadas"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Adicionar gráfico manual */}
      <Modal
        open={addWidgetModalOpen}
        onClose={() => setAddWidgetModalOpen(false)}
        title="Adicionar gráfico ao painel"
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setAddWidgetModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleAddManualWidget}>
              Adicionar
            </Button>
          </>
        }
      >
        <form onSubmit={handleAddManualWidget} className="space-y-3.5">
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Título</label>
            <input
              value={widgetForm.title}
              onChange={(e) => setWidgetForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Ex.: Distribuição por categoria"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Tipo de gráfico</label>
              <select
                value={widgetForm.chartType}
                onChange={(e) =>
                  setWidgetForm((p) => ({ ...p, chartType: e.target.value as BiChartType }))
                }
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                {(Object.keys(BI_CHART_TYPE_LABELS) as BiChartType[]).map((t) => (
                  <option key={t} value={t}>{BI_CHART_TYPE_LABELS[t]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Agregação</label>
              <select
                value={widgetForm.agg}
                onChange={(e) => setWidgetForm((p) => ({ ...p, agg: e.target.value as BiAggType }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="sum">Soma</option>
                <option value="mean">Média</option>
                <option value="median">Mediana</option>
                <option value="max">Máximo</option>
                <option value="min">Mínimo</option>
                <option value="count">Contagem</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Eixo X / Linha</label>
              <select
                value={widgetForm.xCol}
                onChange={(e) => setWidgetForm((p) => ({ ...p, xCol: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Automático</option>
                <option value="__period__">Período (agrupado)</option>
                <option value="__corr__">Correlação (mapa de calor)</option>
                {allCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Eixo Y / Métrica</label>
              <select
                value={widgetForm.yCol}
                onChange={(e) => setWidgetForm((p) => ({ ...p, yCol: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Automático</option>
                {numCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          {(widgetForm.chartType === 'comparison' || widgetForm.chartType === 'heatmap' || widgetForm.chartType === 'scatter') && (
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">
                {widgetForm.chartType === 'scatter' ? 'Rótulo do ponto (opcional)' : 'Série / Coluna de comparação'}
              </label>
              <select
                value={widgetForm.seriesCol}
                onChange={(e) => setWidgetForm((p) => ({ ...p, seriesCol: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
              >
                <option value="">Automático</option>
                {allCols.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
};
