import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileBarChart2,
  FolderOpen,
  ImagePlus,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { fetchAgentTraces } from '../../services/agentsApi';
import { fetchSqlHistory } from '../../services/databaseApi';
import { fetchPythonHistory } from '../../services/pythonApi';
import { listExecutiveReports } from '../../services/reportsApi';
import { ActivityItem } from '../../types/platform';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '../../utils/formatters';
import { Button, Panel, StatCard } from '../ui/Primitives';
import { AnalyticsAreaChart, AnalyticsBarChart } from '../charts/AnalyticsCharts';
import heroPrismBackdrop from '../../assets/images/hero_executive_prism_1797944088696.jpg';

const ACTIVITY_LABELS: Record<string, string> = {
  analysis: 'Análise IA',
  import: 'Arquivo',
  sql: 'SQL',
  python: 'Python',
  report: 'Relatório',
  chat: 'Chat IA',
};

type ServiceTone = 'success' | 'warning' | 'danger' | 'neutral';

const SERVICE_TONE_CLASSES: Record<ServiceTone, string> = {
  success: 'border-status-success/40 text-status-success bg-status-success/10',
  warning: 'border-status-warning/40 text-status-warning bg-status-warning/10',
  danger: 'border-status-danger/40 text-status-danger bg-status-danger/10',
  neutral: 'border-line text-ink-muted bg-fill-subtle',
};

export const OverviewView: React.FC = () => {
  const {
    datasets,
    backendDatasets,
    backendLoading,
    backendError,
    refreshBackendDatasets,
    analyses,
    reports,
    activities,
    chatSessions,
    activeChatId,
    connections,
    systemStatus,
    setActiveRoute,
    setNewAnalysisModalOpen,
    settings,
    updateSettings,
    pushToast,
    hasDemoData,
    loadDemoData,
    clearDemoData,
    theme,
  } = usePlatform();

  const [chartRange, setChartRange] = useState<'6m' | '12m'>('12m');
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [liveStats, setLiveStats] = useState({
    sqlCount: 0,
    aiTracesCount: 0,
    pythonCount: 0,
    reportsCount: 0,
    loaded: false,
  });
  const [liveActivities, setLiveActivities] = useState<ActivityItem[]>([]);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      fetchSqlHistory(),
      fetchAgentTraces(),
      fetchPythonHistory(),
      listExecutiveReports(),
    ]).then(([sqlRes, traceRes, pyRes, repRes]) => {
      if (!active) return;
      const sqlList = sqlRes.status === 'fulfilled' ? sqlRes.value : [];
      const traceList = traceRes.status === 'fulfilled' ? traceRes.value : [];
      const pyList = pyRes.status === 'fulfilled' ? pyRes.value : [];
      const repList = repRes.status === 'fulfilled' ? repRes.value : [];

      setLiveStats({
        sqlCount: sqlList.length,
        aiTracesCount: traceList.length,
        pythonCount: pyList.length,
        reportsCount: repList.length,
        loaded: true,
      });

      const merged: ActivityItem[] = [
        ...traceList.slice(0, 4).map((t) => ({
          id: `ov_tr_${t.id}`,
          type: 'analysis' as const,
          title: t.question.slice(0, 72),
          description: `${t.datasetName || 'Sessão'} · ${(t.totalDurationMs / 1000).toFixed(1)}s`,
          timestamp: t.createdAt,
          route: 'process' as const,
        })),
        ...sqlList.slice(0, 3).map((s) => ({
          id: `ov_sql_${s.id}`,
          type: 'sql' as const,
          title: s.title || 'Consulta SQL',
          description: `${s.sourceName} · ${s.rowCount} linha(s)`,
          timestamp: s.executedAt,
          route: 'sql' as const,
        })),
        ...pyList.slice(0, 3).map((p) => ({
          id: `ov_py_${p.id}`,
          type: 'python' as const,
          title: p.title || 'Execução Python',
          description: `${p.datasetName || 'Sem base'} · ${p.executionMs} ms`,
          timestamp: p.executedAt,
          route: 'python' as const,
        })),
        ...repList.slice(0, 3).map((r) => ({
          id: `ov_rep_${r.id}`,
          type: 'report' as const,
          title: r.title,
          description: `${r.datasetName} · ${r.category}`,
          timestamp: r.createdAt,
          route: 'reports' as const,
        })),
      ];
      setLiveActivities(merged);
    });
    return () => {
      active = false;
    };
  }, []);

  const totalRows = useMemo(
    () => datasets.reduce((acc, d) => acc + d.rowCount, 0),
    [datasets]
  );

  const revenueSeries = useMemo(() => {
    const base = datasets.find((d) => d.isBackendStored) || datasets.find((d) => d.id === 'ds_vendas_2026') || datasets[0];
    if (!base) return [];
    const points = base.rows.slice(0, 12).map((row, idx) => ({
      label: String(row.mes ?? row.data ?? row.categoria ?? row.segmento ?? row.transportadora ?? `P${idx + 1}`).slice(0, 12),
      primary: Number(row.receita ?? row.valor ?? row.mrr ?? row.entregas ?? 0),
      secondary: Number(
        row.pedidos !== undefined
          ? Number(row.pedidos) * 80
          : row.quantidade !== undefined
          ? Number(row.quantidade) * 40
          : row.clientes_ativos !== undefined
          ? Number(row.clientes_ativos) * 40
          : 0
      ),
    }));
    return chartRange === '6m' ? points.slice(-6) : points;
  }, [datasets, chartRange]);

  const datasetDistribution = useMemo(
    () =>
      datasets.slice(0, 6).map((d) => ({
        label: d.name.length > 14 ? `${d.name.slice(0, 14)}…` : d.name,
        primary: d.rowCount,
      })),
    [datasets]
  );

  const recentFeed = useMemo(() => {
    const all = [...liveActivities, ...activities];
    all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return all.slice(0, 6);
  }, [liveActivities, activities]);

  const firstName = settings.userName.split(' ')[0] || 'Analista';
  const totalAiRuns = liveStats.loaded ? liveStats.aiTracesCount : analyses.length;
  const totalReports = liveStats.loaded ? liveStats.reportsCount : reports.length;

  const activeChat =
    chatSessions.find((session) => session.id === activeChatId) ?? chatSessions[0];
  const chatPreview = activeChat?.messages.slice(-3) ?? [];

  const lastUpdate = lastRefresh ?? recentFeed[0]?.timestamp ?? null;

  const handleRefresh = async () => {
    await refreshBackendDatasets();
    setLastRefresh(new Date().toISOString());
  };

  const handleHeroImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({ type: 'error', title: 'Arquivo inválido', message: 'Selecione uma imagem (PNG, JPG ou WebP).' });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      pushToast({ type: 'error', title: 'Imagem muito grande', message: 'Use uma imagem de até 8 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1280;
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/webp', 0.86);
        setHeroImgFailed(false);
        updateSettings({ heroImageUrl: dataUrl });
        pushToast({ type: 'success', title: 'Plano de fundo atualizado', message: 'Sua imagem foi aplicada ao painel principal.' });
      };
      img.onerror = () =>
        pushToast({ type: 'error', title: 'Erro ao ler imagem', message: 'Tente outro arquivo.' });
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleHeroImageReset = () => {
    setHeroImgFailed(false);
    updateSettings({ heroImageUrl: undefined });
    pushToast({ type: 'info', title: 'Fundo padrão restaurado', message: 'O visual arquitetônico original está ativo novamente.' });
  };

  const activeHeroImage = settings.heroImageUrl || heroPrismBackdrop;
  const isDark = theme === 'dark';

  const services: { label: string; state: string; tone: ServiceTone; icon: React.FC<{ className?: string }> }[] = [
    {
      label: 'Banco',
      icon: Database,
      state: backendError ? 'Instável' : backendLoading ? 'Conectando' : 'Online',
      tone: backendError ? 'danger' : backendLoading ? 'warning' : 'success',
    },
    {
      label: 'IA',
      icon: Cpu,
      state:
        systemStatus === 'processing' ? 'Processando' : systemStatus === 'error' ? 'Atenção' : 'Ativa',
      tone:
        systemStatus === 'processing' ? 'warning' : systemStatus === 'error' ? 'danger' : 'success',
    },
    {
      label: 'Analytics',
      icon: FileBarChart2,
      state: backendDatasets.length > 0 ? 'Online' : 'Aguardando',
      tone: backendDatasets.length > 0 ? 'success' : 'neutral',
    },
    {
      label: 'Segurança',
      icon: ShieldCheck,
      state: window.isSecureContext ? 'Ativa' : 'HTTP local',
      tone: window.isSecureContext ? 'success' : 'warning',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Executivo */}
      <section className="group/hero relative overflow-hidden rounded-2xl border border-white/15 dark:border-white/12 shadow-[0_24px_60px_-28px_rgba(8,13,25,0.65)] min-h-[268px] flex flex-col justify-center">
        {/* Fundo artístico de alto padrão ou imagem enviada pelo usuário */}
        {!heroImgFailed && (
          <img
            src={activeHeroImage}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-right scale-[1.01] transition-transform duration-700 ease-out group-hover/hero:scale-[1.03]"
          />
        )}

        {/* Scrim editorial calibrado para legibilidade total em ambos os temas */}
        <div
          className="absolute inset-0"
          style={{
            background: isDark
              ? 'linear-gradient(100deg, rgba(8,13,25,0.92) 0%, rgba(10,16,32,0.78) 46%, rgba(8,13,25,0.34) 100%)'
              : 'linear-gradient(100deg, rgba(12,20,38,0.88) 0%, rgba(18,28,52,0.72) 50%, rgba(12,20,38,0.32) 100%)',
          }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-white/30 via-sky-200/20 to-transparent"
          aria-hidden="true"
        />

        {/* Botão discreto para personalizar ou restaurar a imagem de fundo */}
        <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-1.5 opacity-80 sm:opacity-0 sm:group-hover/hero:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
          <label
            htmlFor="hero-bg-upload"
            title="Usar imagem própria no painel"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-slate-950/60 hover:bg-slate-950/80 border border-white/15 text-[11px] font-medium text-slate-100 backdrop-blur-md cursor-pointer transition-colors"
          >
            <ImagePlus className="w-3.5 h-3.5 text-sky-300" />
            <span>{settings.heroImageUrl ? 'Trocar fundo' : 'Personalizar fundo'}</span>
          </label>
          <input
            id="hero-bg-upload"
            type="file"
            accept="image/*"
            onChange={handleHeroImageUpload}
            className="hidden"
          />
          {settings.heroImageUrl && (
            <button
              type="button"
              onClick={handleHeroImageReset}
              title="Restaurar imagem padrão"
              aria-label="Restaurar imagem padrão"
              className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-slate-950/60 hover:bg-rose-950/75 border border-white/15 text-slate-200 hover:text-rose-200 backdrop-blur-md cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="relative z-10 p-6 sm:p-8 lg:p-10 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-end">
          <div className="min-w-0">
            <p className="text-sm text-slate-200/90 font-medium">Olá, {firstName}</p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl xl:text-[44px] font-bold tracking-tight leading-[1.06] text-white text-balance">
              DATA AI{' '}
              <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-indigo-300 bg-clip-text text-transparent">
                AGENT
              </span>
            </h1>
            <p className="mt-3 text-sm sm:text-[15px] text-slate-200/85 max-w-xl leading-relaxed">
              Seu agente inteligente de análise de dados. Converse com suas bases, explore SQL e Python, visualize indicadores e tome decisões com precisão.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button onClick={() => setNewAnalysisModalOpen(true)}>
                <Sparkles className="w-4 h-4" />
                <span>Começar agora</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <button
                type="button"
                onClick={() => setActiveRoute('import')}
                className="inline-flex items-center justify-center gap-2 font-medium rounded-lg px-4 py-2 text-sm min-h-[38px] bg-white/12 hover:bg-white/20 text-white border border-white/22 backdrop-blur-md transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Importar dados</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 min-w-0">
            <div className="rounded-xl border border-white/15 bg-slate-950/45 backdrop-blur-xl px-4 py-3 flex items-center gap-3">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  backendError ? 'text-rose-400' : 'text-emerald-400'
                }`}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {backendError
                    ? 'Banco com instabilidade'
                    : connections.length > 0
                    ? 'Banco conectado'
                    : 'Backend conectado'}
                </p>
                <p className="text-[11px] text-slate-300/80 truncate">
                  {backendError
                    ? backendError
                    : connections.length > 0
                    ? `${connections.length} conexão(ões) · ${connections[0].engine}`
                    : `Sessão segura · ${backendDatasets.length} base(s) no servidor`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={backendLoading}
              className="rounded-xl border border-white/15 bg-slate-950/45 hover:bg-slate-950/60 backdrop-blur-xl px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-70"
            >
              <div className="min-w-0">
                <p className="text-[11px] text-slate-300/80">Última atualização</p>
                <p className="text-sm font-medium text-white truncate">
                  {lastUpdate ? formatRelativeTime(lastUpdate) : 'Sem registros ainda'}
                </p>
              </div>
              <RefreshCw
                className={`w-4 h-4 text-sky-300 shrink-0 ${backendLoading ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>
      </section>

      {hasDemoData && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
          <p className="text-status-warning font-medium">
            Modo de demonstração ativo: os exemplos carregados são fictícios e servem apenas para testar a interface.
          </p>
          <Button variant="secondary" size="sm" onClick={clearDemoData}>
            Remover dados de exemplo
          </Button>
        </div>
      )}

      {/* KPIs principais conectados aos dados reais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Arquivos analisados"
          value={formatNumber(datasets.length)}
          delta={`${backendDatasets.length} no servidor`}
          meta={`${formatCompactNumber(totalRows)} linhas catalogadas`}
          accent="cyan"
          icon={<FolderOpen className="w-4 h-4" />}
        />
        <StatCard
          label="Consultas SQL"
          value={formatNumber(liveStats.sqlCount)}
          delta={liveStats.pythonCount > 0 ? `${liveStats.pythonCount} Python` : 'SQLite / Postgres'}
          meta="Consultas executadas na sessão"
          accent="violet"
          icon={<TerminalSquare className="w-4 h-4" />}
        />
        <StatCard
          label="Análises com IA"
          value={formatNumber(totalAiRuns)}
          delta="Multiagente"
          meta="Execuções registradas"
          accent="green"
          icon={<Cpu className="w-4 h-4" />}
        />
        <StatCard
          label="Relatórios executivos"
          value={formatNumber(totalReports)}
          delta="PDF / Excel"
          meta="Documentos prontos para diretoria"
          accent="amber"
          icon={<FileBarChart2 className="w-4 h-4" />}
        />
      </div>

      {/* Gráficos + Chat IA */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="p-5 xl:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-ink">Visão geral</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                {datasets[0]?.name ?? 'Importe uma base'} · evolução e volume
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-inset border border-line self-start">
              <button
                type="button"
                onClick={() => setChartRange('6m')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartRange === '6m'
                    ? 'bg-card text-ink border border-brand-cyan/30'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                6 períodos
              </button>
              <button
                type="button"
                onClick={() => setChartRange('12m')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartRange === '12m'
                    ? 'bg-card text-ink border border-brand-cyan/30'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                12 períodos
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted mb-3">
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-0.5 bg-brand-blue rounded-full" />
              Métrica principal
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-0.5 bg-brand-purple rounded-full" />
              Volume proporcional
            </span>
          </div>

          {revenueSeries.length > 0 ? (
            <AnalyticsAreaChart
              data={revenueSeries}
              primaryLabel="Métrica principal"
              secondaryLabel="Volume"
              height={256}
            />
          ) : (
            <div className="h-[256px] rounded-xl border border-dashed border-line bg-surface-inset flex flex-col items-center justify-center text-center px-6 gap-3">
              <p className="text-sm font-medium text-ink">Nenhuma base carregada ainda</p>
              <p className="text-xs text-ink-muted max-w-md">
                Importe um arquivo CSV/Excel real para visualizar métricas e séries aqui ou carregue um conjunto de exemplo para explorar a plataforma.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                <Button size="sm" onClick={() => setActiveRoute('import')}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importar arquivo</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={loadDemoData}>
                  Carregar dados de exemplo
                </Button>
              </div>
            </div>
          )}
        </Panel>

        <Panel className="p-5 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-brand-cyan-soft border border-brand-cyan/25 flex items-center justify-center text-brand-cyan shrink-0">
                <MessageSquare className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-ink truncate">Chat com IA</h2>
                <p className="text-[11px] text-status-success flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                  IA online
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-2.5 overflow-hidden">
            {chatPreview.length > 0 ? (
              chatPreview.map((message) => (
                <div
                  key={message.id}
                  className={`rounded-xl px-3 py-2 text-xs leading-relaxed border ${
                    message.role === 'user'
                      ? 'ml-6 bg-brand-blue-soft border-brand-blue/20 text-ink'
                      : 'mr-6 bg-surface-inset border-line text-ink-muted'
                  }`}
                >
                  <p className="line-clamp-3">{message.content}</p>
                </div>
              ))
            ) : (
              <div className="h-full min-h-[140px] rounded-xl border border-dashed border-line bg-surface-inset flex items-center justify-center px-4 text-center text-xs text-ink-subtle">
                Nenhuma conversa ainda. Abra o chat para perguntar sobre seus dados.
              </div>
            )}
          </div>

          <Button
            variant="secondary"
            size="sm"
            className="mt-3 w-full"
            onClick={() => setActiveRoute('chat')}
          >
            <span>Abrir chat</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </Panel>
      </div>

      {/* Distribuição + Atividades + Serviços */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-ink">Registros por base</h2>
            <p className="text-xs text-ink-muted mt-0.5">Distribuição atual das tabelas carregadas</p>
          </div>
          <div className="min-h-[220px]">
            {datasetDistribution.length > 0 ? (
              <AnalyticsBarChart data={datasetDistribution} primaryLabel="Registros" height={220} />
            ) : (
              <div className="h-[220px] rounded-xl border border-dashed border-line bg-surface-inset flex items-center justify-center text-xs text-ink-subtle text-center px-4">
                Aguardando importação de bases reais.
              </div>
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
            <div>
              <h2 className="text-base font-semibold text-ink">Atividades recentes</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Feed unificado de análises, SQL, Python e relatórios
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('history')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-cyan hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver histórico
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-line">
            {recentFeed.length > 0 ? (
              recentFeed.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setActiveRoute(act.route)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-brand-cyan/[0.04] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{act.title}</p>
                    <p className="mt-0.5 text-xs text-ink-muted truncate">
                      {ACTIVITY_LABELS[act.type] ?? act.type}
                      <span className="mx-1.5 text-ink-subtle" aria-hidden="true">·</span>
                      {act.description}
                    </p>
                  </div>
                  <span className="text-xs text-ink-subtle tabular-nums whitespace-nowrap shrink-0">
                    {formatRelativeTime(act.timestamp)}
                  </span>
                </button>
              ))
            ) : (
              <div className="px-5 py-10 text-center text-xs text-ink-subtle">
                Nenhuma atividade registrada ainda nesta sessão.
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Serviços + atalhos */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="p-5 xl:col-span-2">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-ink">Status dos serviços</h2>
              <p className="text-xs text-ink-muted mt-0.5">Sinais reais da sessão e do backend</p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {services.map((service) => {
              const Icon = service.icon;
              return (
                <div
                  key={service.label}
                  className="rounded-xl border border-line bg-surface-inset px-3 py-4 flex flex-col items-center gap-2 text-center"
                >
                  <span
                    className={`w-10 h-10 rounded-full border flex items-center justify-center ${SERVICE_TONE_CLASSES[service.tone]}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink">{service.label}</p>
                    <p className="text-[11px] text-ink-subtle truncate">{service.state}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Ações rápidas</h2>
            <p className="text-xs text-ink-muted mt-0.5">Acesso direto aos motores</p>
            <div className="mt-4 space-y-2.5">
              {[
                { label: 'Chat com IA', desc: 'Perguntas em linguagem natural', icon: MessageSquare, route: 'chat' as const },
                { label: 'Dashboards', desc: 'Gráficos e filtros dinâmicos', icon: Sparkles, route: 'dashboards' as const },
                { label: 'Consultas SQL', desc: 'SQLite e PostgreSQL somente leitura', icon: Database, route: 'sql' as const },
                { label: 'Central de IA', desc: 'Compare os provedores', icon: Cpu, route: 'ai_center' as const },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => setActiveRoute(item.route)}
                    className="w-full p-3 rounded-xl bg-surface-inset border border-line hover:border-brand-cyan/35 hover:bg-card transition-all flex items-center justify-between gap-3 text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-brand-cyan shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink truncate">{item.label}</p>
                        <p className="text-xs text-ink-subtle truncate">{item.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-ink-subtle group-hover:text-brand-cyan group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="pt-4 border-t border-line flex items-center justify-between text-xs text-ink-muted">
            <span>Motores integrados</span>
            <span className="text-brand-cyan font-medium">Gemini · SQL · Python · BI</span>
          </div>
        </Panel>
      </div>
    </div>
  );
};
