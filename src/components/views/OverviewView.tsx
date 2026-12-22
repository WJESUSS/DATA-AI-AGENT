import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileBarChart2,
  FolderOpen,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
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
import dataAgentLogo from '../../assets/images/data-agente-128.png';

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
    hasDemoData,
    loadDemoData,
    clearDemoData,
  } = usePlatform();

  const [chartRange, setChartRange] = useState<'6m' | '12m'>('12m');
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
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
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl glass-panel p-6 sm:p-8">
        <div
          className="absolute -top-28 -right-20 w-80 h-80 rounded-full bg-brand-cyan/15 blur-[100px]"
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-32 left-1/4 w-96 h-96 rounded-full bg-brand-purple/15 blur-[110px]"
          aria-hidden="true"
        />

        <div className="relative z-10 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-center">
          <div className="min-w-0">
            <p className="text-sm text-ink-muted">Olá, {firstName}</p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl xl:text-[42px] font-extrabold tracking-tight leading-[1.08]">
              <span className="text-ink">DATA AI </span>
              <span className="bg-gradient-to-r from-brand-cyan via-brand-blue to-brand-purple bg-clip-text text-transparent">
                AGENT
              </span>
            </h1>
            <p className="mt-2.5 text-sm text-ink-muted max-w-xl leading-relaxed">
              Seu agente inteligente de análise de dados. Converse com seus dados, crie análises,
              visualize informações e tome decisões com o poder da IA.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button onClick={() => setNewAnalysisModalOpen(true)}>
                <Sparkles className="w-4 h-4" />
                <span>Começar agora</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button variant="secondary" onClick={() => setActiveRoute('import')}>
                <Upload className="w-4 h-4" />
                <span>Importar dados</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 min-w-0">
            <div className="hidden sm:flex justify-center xl:justify-start">
              <img
                src={dataAgentLogo}
                alt="DATA AI AGENT"
                className="w-24 h-24 object-contain rounded-2xl border border-brand-cyan/25 bg-surface-inset/60 p-2 shadow-[0_0_45px_-8px_var(--brand-cyan-glow)] animate-ambient-float"
              />
            </div>

            <div className="rounded-xl border border-line bg-card/70 backdrop-blur px-4 py-3 flex items-center gap-3">
              <CheckCircle2
                className={`w-5 h-5 shrink-0 ${
                  backendError ? 'text-status-danger' : 'text-status-success'
                }`}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">
                  {backendError
                    ? 'Banco com instabilidade'
                    : connections.length > 0
                    ? 'Banco conectado'
                    : 'Backend conectado'}
                </p>
                <p className="text-[11px] text-ink-subtle truncate">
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
              className="rounded-xl border border-line bg-card/70 backdrop-blur px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-brand-cyan/40 transition-colors cursor-pointer disabled:opacity-70"
            >
              <div className="min-w-0">
                <p className="text-[11px] text-ink-subtle">Última atualização</p>
                <p className="text-sm font-medium text-ink truncate">
                  {lastUpdate ? formatRelativeTime(lastUpdate) : 'Sem registros ainda'}
                </p>
              </div>
              <RefreshCw
                className={`w-4 h-4 text-brand-cyan shrink-0 ${backendLoading ? 'animate-spin' : ''}`}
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
