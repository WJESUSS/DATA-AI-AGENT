import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  CloudUpload,
  Cpu,
  Database,
  FileBarChart2,
  History,
  ImagePlus,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { lazy, Suspense } from 'react';
import { usePlatform } from '../../context/PlatformContext';
import { fetchAgentTraces } from '../../services/agentsApi';
import { fetchSqlHistory, listDbConnections } from '../../services/databaseApi';
import { fetchPythonHistory } from '../../services/pythonApi';
import { listExecutiveReports } from '../../services/reportsApi';
import { sendChatMessageToGemini } from '../../services/chatApi';
import { loadFromStorage, saveToStorage } from '../../services/storage';
import { ActivityItem, AnalysisTrace, ChatMessage, PublicDbConnection } from '../../types/platform';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '../../utils/formatters';
import heroRobotBackdrop from '../../assets/images/orange_robot_hero_1798486772758.webp';
import robotAvatar from '../../assets/images/orange_robot_avatar_1798486773249.webp';

interface OverviewLiveStats {
  sqlCount: number;
  aiTracesCount: number;
  pythonCount: number;
  reportsCount: number;
  avgDurationSec: number;
  loaded: boolean;
}

interface OverviewLiveCache {
  stats: OverviewLiveStats;
  activities: ActivityItem[];
  dbConnections: PublicDbConnection[];
  traces: AnalysisTrace[];
  cachedAt: string;
}

const OVERVIEW_CACHE_KEY = 'overview_live_cache';
const EMPTY_LIVE_STATS: OverviewLiveStats = {
  sqlCount: 0,
  aiTracesCount: 0,
  pythonCount: 0,
  reportsCount: 0,
  avgDurationSec: 0,
  loaded: false,
};

const OverviewEvolutionChart = lazy(() =>
  import('../charts/OverviewCharts').then((m) => ({ default: m.OverviewEvolutionChart }))
);
const OverviewCategoryDonut = lazy(() =>
  import('../charts/OverviewCharts').then((m) => ({ default: m.OverviewCategoryDonut }))
);
const OverviewChatMiniBar = lazy(() =>
  import('../charts/OverviewCharts').then((m) => ({ default: m.OverviewChatMiniBar }))
);

const ACTIVITY_LABELS: Record<string, string> = {
  analysis: 'Análise IA',
  import: 'Arquivo',
  sql: 'SQL',
  python: 'Python',
  report: 'Relatório',
  chat: 'Chat IA',
};

const ACTIVITY_COLORS: Record<string, string> = {
  analysis: 'bg-emerald-500/12 border-emerald-500/28 text-status-success',
  report: 'bg-[#FFC247]/12 border-[#FFC247]/28 text-[#B46A00] dark:text-[#FFC247]',
  sql: 'bg-[#FF8A00]/12 border-[#FF8A00]/28 text-[#C96200] dark:text-[#FF8A00]',
  python: 'bg-[#FFB02E]/12 border-[#FFB02E]/28 text-[#B45309] dark:text-[#FFB02E]',
  import: 'bg-blue-500/12 border-blue-500/28 text-blue-600 dark:text-blue-400',
  chat: 'bg-[#FF8A00]/12 border-[#FF8A00]/28 text-[#C96200] dark:text-[#FFB02E]',
};

const DONUT_COLORS = ['#FF8A00', '#FFC247', '#60A5FA', '#22C55E', '#A3A3A3'];

type PeriodKey = '7d' | '30d' | '90d' | '1y';

const PERIOD_OPTIONS: { id: PeriodKey; label: string; days: number }[] = [
  { id: '7d', label: '7 dias', days: 7 },
  { id: '30d', label: '30 dias', days: 30 },
  { id: '90d', label: '90 dias', days: 90 },
  { id: '1y', label: '1 ano', days: 365 },
];

interface SparklineProps {
  values: number[];
  color: string;
  gradId: string;
}

const MiniSparkline: React.FC<SparklineProps> = ({ values, color, gradId }) => {
  const safe = values.length >= 2 ? values : [1, 2, 1.5, 3, 2.4, 4, 3.6];
  const max = Math.max(...safe, 1);
  const min = Math.min(...safe, 0);
  const span = Math.max(max - min, 1);
  const w = 110;
  const h = 42;
  const pts = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * w;
    const y = h - 4 - ((v - min) / span) * (h - 10);
    return { x, y };
  });
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-[100px] h-[38px] shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

interface KpiCardProps {
  label: string;
  value: string;
  delta: string;
  accent: 'cyan' | 'violet' | 'green' | 'amber';
  icon: React.ReactNode;
  spark: number[];
  onClick?: () => void;
}

const KPI_STYLE: Record<
  KpiCardProps['accent'],
  { color: string; hoverBorder: string; iconTone: string; deltaText: string }
> = {
  cyan: {
    color: '#FF8A00',
    hoverBorder: 'hover:border-[#FF8A00]/38',
    iconTone: 'bg-[#FF8A00]/10 border-[#FF8A00]/22 text-[#C96200] dark:text-[#FF8A00]',
    deltaText: 'text-[#C96200] dark:text-[#FFB02E]',
  },
  violet: {
    color: '#FFC247',
    hoverBorder: 'hover:border-[#FFC247]/38',
    iconTone: 'bg-[#FFC247]/10 border-[#FFC247]/22 text-[#9A5B00] dark:text-[#FFC247]',
    deltaText: 'text-ink-muted',
  },
  green: {
    color: '#22C55E',
    hoverBorder: 'hover:border-status-success/36',
    iconTone: 'bg-status-success/10 border-status-success/22 text-status-success',
    deltaText: 'text-status-success',
  },
  amber: {
    color: '#FFB02E',
    hoverBorder: 'hover:border-[#FFB02E]/38',
    iconTone: 'bg-[#FFB02E]/10 border-[#FFB02E]/22 text-[#B45309] dark:text-[#FFB02E]',
    deltaText: 'text-ink-muted',
  },
};

const KpiSparkCard: React.FC<KpiCardProps> = ({ label, value, delta, accent, icon, spark, onClick }) => {
  const s = KPI_STYLE[accent];
  const gradId = React.useId().replace(/:/g, '');
  return (
    <button
      type="button"
      onClick={onClick}
      className={`glass-panel group relative overflow-hidden rounded-2xl p-4 sm:p-5 text-left transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 cursor-pointer ${s.hoverBorder}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <span className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${s.iconTone}`}>
            {icon}
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-ink-muted truncate">{label}</p>
            <p className="mt-1 font-display text-[28px] font-extrabold text-ink tabular-nums leading-none tracking-[-0.03em]">
              {value}
            </p>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <span className={`text-[11.5px] font-medium tabular-nums truncate ${s.deltaText}`}>
          {delta}
        </span>
        <MiniSparkline values={spark} color={s.color} gradId={`sp_${gradId}`} />
      </div>
    </button>
  );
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
    createChatSession,
    updateChatSession,
    setActiveChatId,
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

  const [period, setPeriod] = useState<PeriodKey>('7d');
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const initialCache = useMemo(
    () => loadFromStorage<OverviewLiveCache | null>(OVERVIEW_CACHE_KEY, null),
    []
  );
  const [dbConnections, setDbConnections] = useState<PublicDbConnection[]>(
    () => initialCache?.dbConnections ?? []
  );
  const [traces, setTraces] = useState<AnalysisTrace[]>(() => initialCache?.traces ?? []);
  const [liveStats, setLiveStats] = useState<OverviewLiveStats>(
    () => initialCache?.stats ?? EMPTY_LIVE_STATS
  );
  const [liveActivities, setLiveActivities] = useState<ActivityItem[]>(
    () => initialCache?.activities ?? []
  );
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const loadSummary = () => {
      Promise.allSettled([
        fetchSqlHistory(),
        fetchAgentTraces(),
        fetchPythonHistory(),
        listExecutiveReports(),
        listDbConnections(),
      ]).then(([sqlRes, traceRes, pyRes, repRes, dbRes]) => {
        if (!active) return;
        const sqlList = sqlRes.status === 'fulfilled' ? sqlRes.value : [];
        const traceList = traceRes.status === 'fulfilled' ? traceRes.value : [];
        const pyList = pyRes.status === 'fulfilled' ? pyRes.value : [];
        const repList = repRes.status === 'fulfilled' ? repRes.value : [];
        const dbList = dbRes.status === 'fulfilled' ? dbRes.value : [];

        const totalDur = traceList.reduce((acc, t) => acc + (t.totalDurationMs || 0), 0);
        const avgSec = traceList.length > 0 ? totalDur / traceList.length / 1000 : 0;

        const nextStats: OverviewLiveStats = {
          sqlCount: sqlList.length,
          aiTracesCount: traceList.length,
          pythonCount: pyList.length,
          reportsCount: repList.length,
          avgDurationSec: avgSec,
          loaded: true,
        };

        const merged: ActivityItem[] = [
          ...traceList.slice(0, 5).map((t) => ({
            id: `ov_tr_${t.id}`,
            type: 'analysis' as const,
            title: t.question.slice(0, 64),
            description: `${t.datasetName || 'Sessão'} · ${(t.totalDurationMs / 1000).toFixed(1)}s`,
            timestamp: t.createdAt,
            route: 'process' as const,
          })),
          ...sqlList.slice(0, 4).map((s) => ({
            id: `ov_sql_${s.id}`,
            type: 'sql' as const,
            title: s.title || 'Consulta SQL executada',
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
            title: `Relatório: ${r.title}`,
            description: `${r.datasetName} · ${r.category}`,
            timestamp: r.createdAt,
            route: 'reports' as const,
          })),
        ];

        const compactTraces = traceList.slice(0, 7);
        setTraces(compactTraces);
        setDbConnections(dbList);
        setLiveStats(nextStats);
        setLiveActivities(merged);

        // Só atualiza cache local se ao menos uma chamada retornou dados reais do servidor
        const anyFulfilled =
          sqlRes.status === 'fulfilled' ||
          traceRes.status === 'fulfilled' ||
          pyRes.status === 'fulfilled' ||
          repRes.status === 'fulfilled' ||
          dbRes.status === 'fulfilled';
        if (anyFulfilled) {
          saveToStorage<OverviewLiveCache>(OVERVIEW_CACHE_KEY, {
            stats: nextStats,
            activities: merged,
            dbConnections: dbList,
            traces: compactTraces.map((t) => ({ ...t, steps: [] })),
            cachedAt: new Date().toISOString(),
          });
        }
      });
    };

    // Agenda a busca secundária logo após o primeiro paint para resposta imediata no celular
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let timerId: number | undefined;
    let idleId: number | undefined;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(loadSummary, { timeout: 500 });
    } else {
      timerId = window.setTimeout(loadSummary, 80);
    }

    return () => {
      active = false;
      if (idleId !== undefined && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const firstName = settings.userName.split(' ')[0] || 'Analista';
  const totalAiRuns = liveStats.loaded ? liveStats.aiTracesCount : analyses.length;
  const totalReports = liveStats.loaded ? liveStats.reportsCount : reports.length;
  const totalQueries = liveStats.sqlCount + liveStats.pythonCount + totalAiRuns;
  const totalRows = useMemo(() => datasets.reduce((acc, d) => acc + d.rowCount, 0), [datasets]);

  const activeDb = dbConnections.find((c) => c.status === 'connected') || dbConnections[0];

  const recentFeed = useMemo(() => {
    const all = [...liveActivities, ...activities];
    all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return all.slice(0, 4);
  }, [liveActivities, activities]);

  // Evolução das consultas baseada em dados reais (dataset ou histórico real por período)
  const evolutionSeries = useMemo(() => {
    const periodDef = PERIOD_OPTIONS.find((p) => p.id === period) ?? PERIOD_OPTIONS[0];
    const now = Date.now();
    const cutoff = now - periodDef.days * 86_400_000;

    const allEvents = [...liveActivities, ...activities].filter(
      (item) => new Date(item.timestamp).getTime() >= cutoff
    );

    if (allEvents.length > 0 && period === '7d') {
      const buckets: { label: string; valor: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now - i * 86_400_000);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }).replace('.', '');
        const count = allEvents.filter((e) => e.timestamp.slice(0, 10) === key).length;
        buckets.push({ label, valor: count });
      }
      return buckets;
    }

    const base = datasets.find((d) => d.isBackendStored) || datasets[0];
    if (base && base.rows.length > 0) {
      const sliceCount = period === '7d' ? 7 : period === '30d' ? 10 : period === '90d' ? 12 : 12;
      const numericCol = base.columns.find((c) => c.type === 'number')?.name;
      const labelCol = base.columns.find((c) => c.type === 'string' || c.type === 'date')?.name;
      return base.rows.slice(0, sliceCount).map((row, idx) => ({
        label: String(labelCol ? row[labelCol] ?? `P${idx + 1}` : `P${idx + 1}`).slice(0, 10),
        valor: numericCol ? Number(row[numericCol] ?? 0) : idx + 1,
      }));
    }

    return [];
  }, [datasets, liveActivities, activities, period]);

  // Distribuição por categoria (real: coluna categórica da base ativa ou tipos de atividade reais)
  const categoryBreakdown = useMemo(() => {
    const base = datasets.find((d) => d.isBackendStored) || datasets[0];
    if (base && base.rows.length > 0) {
      const catCol = base.columns.find((c) => c.type === 'string')?.name;
      if (catCol) {
        const counts = new Map<string, number>();
        for (const r of base.rows.slice(0, 300)) {
          const k = String(r[catCol] ?? 'Outros').trim() || 'Outros';
          counts.set(k, (counts.get(k) || 0) + 1);
        }
        const entries = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4);
        const sum = entries.reduce((a, [, v]) => a + v, 0) || 1;
        return entries.map(([label, value], i) => ({
          label: label.length > 14 ? `${label.slice(0, 14)}…` : label,
          value,
          pct: Math.round((value / sum) * 100),
          color: DONUT_COLORS[i % DONUT_COLORS.length],
        }));
      }
    }

    const counts = new Map<string, number>();
    for (const a of [...liveActivities, ...activities]) {
      const key = ACTIVITY_LABELS[a.type] ?? 'Outros';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = entries.reduce((a, [, v]) => a + v, 0) || 1;
    return entries.map(([label, value], i) => ({
      label,
      value,
      pct: Math.round((value / sum) * 100),
      color: DONUT_COLORS[i % DONUT_COLORS.length],
    }));
  }, [datasets, liveActivities, activities]);

  const activeChat = chatSessions.find((s) => s.id === activeChatId) ?? chatSessions[0];
  const chatMessages: ChatMessage[] = activeChat?.messages.slice(-5) ?? [];

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [chatMessages.length, chatSending]);

  const lastUpdateIso = lastRefresh ?? recentFeed[0]?.timestamp ?? null;
  const formattedLastUpdate = lastUpdateIso
    ? new Date(lastUpdateIso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).replace(',', ' -')
    : 'Aguardando sincronização';

  const handleRefresh = async () => {
    await refreshBackendDatasets();
    setLastRefresh(new Date().toISOString());
    pushToast({ type: 'info', title: 'Dados atualizados', message: 'Status e bases sincronizados.' });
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
        pushToast({ type: 'success', title: 'Imagem atualizada', message: 'Sua nova imagem foi aplicada ao banner.' });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleHeroImageReset = () => {
    setHeroImgFailed(false);
    updateSettings({ heroImageUrl: undefined });
    pushToast({ type: 'info', title: 'Imagem padrão restaurada', message: 'A robô futurista voltou ao destaque.' });
  };

  const handleSendChat = async (promptOverride?: string) => {
    const text = (promptOverride ?? chatInput).trim();
    if (!text || chatSending) return;
    setChatInput('');
    setChatError(null);
    setChatSending(true);
    try {
      const targetDataset = backendDatasets[0]?.id || undefined;
      const result = await sendChatMessageToGemini({
        sessionId: activeChat?.id,
        datasetId: targetDataset,
        message: text,
      });
      updateChatSession(result.session);
      setActiveChatId(result.session.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível responder agora.';
      setChatError(message);
    } finally {
      setChatSending(false);
    }
  };

  const services = [
    {
      label: 'Banco',
      icon: Database,
      state: backendError ? 'Instável' : backendLoading ? 'Conectando' : 'Online',
      ok: !backendError,
    },
    {
      label: 'IA',
      icon: Cpu,
      state: systemStatus === 'processing' ? 'Processando' : systemStatus === 'error' ? 'Atenção' : 'Ativa',
      ok: systemStatus !== 'error',
    },
    {
      label: 'Analytics',
      icon: BarChart3,
      state: datasets.length > 0 ? 'Online' : 'Aguardando',
      ok: true,
    },
    {
      label: 'Segurança',
      icon: ShieldCheck,
      state: window.isSecureContext ? 'Ativa' : 'HTTP local',
      ok: window.isSecureContext,
    },
  ];

  const isDark = theme === 'dark';
  const activeHeroImg = settings.heroImageUrl || heroRobotBackdrop;
  const latestChartPoint = evolutionSeries[evolutionSeries.length - 1];

  return (
    <div className="space-y-4">
      {/* LINHA 1: Hero com Robô Futurista + 2 Cards de Status à Direita */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_292px] items-stretch">
        {/* Hero Banner */}
        <section className="group/hero relative overflow-hidden rounded-2xl border border-white/10 dark:border-white/[0.08] shadow-[0_24px_56px_-24px_rgba(0,0,0,0.85)] min-h-[252px] flex flex-col justify-center bg-[#0C0C0C]">
          {!heroImgFailed && (
            <img
              src={activeHeroImg}
              alt="DATA AI AGENT — visualização analítica executiva"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              fetchPriority="high"
              className="absolute inset-0 w-full h-full object-cover object-right transition-transform duration-700 ease-out group-hover/hero:scale-[1.02]"
            />
          )}

          {/* Scrim editorial obsidiana para contraste cristalino */}
          <div
            className="absolute inset-0"
            style={{
              background: isDark
                ? 'linear-gradient(95deg, rgba(8,8,8,0.96) 0%, rgba(12,12,12,0.86) 40%, rgba(12,12,12,0.28) 68%, rgba(8,8,8,0.12) 100%)'
                : 'linear-gradient(95deg, rgba(12,12,12,0.92) 0%, rgba(16,16,16,0.78) 42%, rgba(16,16,16,0.24) 70%, rgba(12,12,12,0.10) 100%)',
            }}
            aria-hidden="true"
          />

          {/* Linha metálica superior sutil */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-[#FF8A00]/55 via-[#FFC247]/28 to-transparent"
            aria-hidden="true"
          />

          {/* Controle discreto para trocar ou restaurar imagem do hero */}
          <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 opacity-80 sm:opacity-0 sm:group-hover/hero:opacity-100 focus-within:opacity-100 transition-opacity">
            <input
              id="hero-robot-upload"
              type="file"
              accept="image/*"
              onChange={handleHeroImageUpload}
              className="sr-only peer"
            />
            <label
              htmlFor="hero-robot-upload"
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#080808]/75 hover:bg-[#141414]/90 border border-white/15 text-[11px] font-medium text-[#F5F5F5] backdrop-blur-md cursor-pointer transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#FF8A00] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#080808]"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#FFB02E]" aria-hidden="true" />
              <span>{settings.heroImageUrl ? 'Trocar imagem' : 'Personalizar'}</span>
            </label>
            {settings.heroImageUrl && (
              <button
                type="button"
                onClick={handleHeroImageReset}
                title="Restaurar imagem padrão"
                aria-label="Restaurar imagem padrão"
                className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-[#080808]/75 hover:bg-rose-950/80 border border-white/15 text-[#F5F5F5] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="relative z-10 p-6 sm:p-8 max-w-[560px]">
            <p className="text-sm sm:text-[15px] font-medium text-[#D4D4D4]">
              Olá, {firstName}
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl xl:text-[44px] font-extrabold tracking-[-0.035em] leading-[1.04]">
              <span className="text-[#F5F5F5]">DATA </span>
              <span className="bg-gradient-to-r from-[#FF8A00] via-[#FFB02E] to-[#FFC247] bg-clip-text text-transparent">
                AI AGENT
              </span>
            </h1>
            <p className="mt-2.5 text-sm sm:text-[15px] font-medium text-[#E5E5E5]">
              Seu agente <span className="text-[#FFB02E]">inteligente de</span> análise de dados
            </p>
            <p className="mt-2 text-xs sm:text-[13.5px] text-[#A8A8A8] leading-relaxed max-w-md">
              Converse com seus dados, crie análises, visualize informações e tome decisões com precisão.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setNewAnalysisModalOpen(true)}
                className="neon-btn inline-flex items-center gap-2 h-10 px-5 rounded-xl text-sm font-bold text-[#0B0B0B] cursor-pointer transition"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Começar agora</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* 2 Status Cards à Direita */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-4">
          <button
            type="button"
            onClick={() => setActiveRoute('database')}
            className="glass-panel glass-panel-hover rounded-2xl p-5 flex items-center gap-3.5 text-left cursor-pointer"
          >
            <span
              className={`w-11 h-11 rounded-full border flex items-center justify-center shrink-0 ${
                backendError
                  ? 'bg-status-danger/12 border-status-danger/35 text-status-danger'
                  : 'bg-status-success/12 border-status-success/35 text-status-success'
              }`}
            >
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-[13px] font-semibold truncate ${backendError ? 'text-status-danger' : 'text-status-success'}`}>
                {backendError ? 'Banco com instabilidade' : 'Banco Conectado'}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted truncate">
                {activeDb
                  ? `${activeDb.engine} · ${activeDb.host || activeDb.database}`
                  : connections.length > 0
                  ? `${connections[0].engine} · ${connections[0].host}`
                  : `Backend · ${backendDatasets.length} base(s)`}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={backendLoading}
            className="glass-panel glass-panel-hover rounded-2xl p-5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-75"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full bg-[#FF8A00]/12 border border-[#FF8A00]/30 flex items-center justify-center shrink-0 text-[#C96200] dark:text-[#FFB02E]">
                <Zap className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[12px] text-ink-muted">Última Atualização</p>
                <p className="mt-0.5 text-xs font-semibold text-ink tabular-nums truncate">
                  {formattedLastUpdate}
                </p>
              </div>
            </div>
            <RefreshCw
              aria-hidden="true"
              className={`w-4 h-4 text-ink-subtle shrink-0 ${backendLoading ? 'animate-spin text-brand-orange' : ''}`}
            />
          </button>
        </div>
      </div>

      {hasDemoData && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-xs">
          <p className="text-status-warning font-medium">
            Modo de demonstração ativo: os exemplos carregados servem apenas para testar o visual.
          </p>
          <button
            type="button"
            onClick={clearDemoData}
            className="px-3 py-1 rounded-lg bg-card border border-line text-ink hover:border-brand-cyan/45 cursor-pointer"
          >
            Remover exemplos
          </button>
        </div>
      )}

      {/* LINHA 2: 4 Cards Horizontais com Sparklines */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiSparkCard
          label="Bases Conectadas"
          value={formatNumber(datasets.length + dbConnections.length)}
          delta={`${backendDatasets.length} no servidor · ${formatCompactNumber(totalRows)} linhas`}
          accent="cyan"
          icon={<Database className="w-5 h-5" />}
          spark={datasets.length > 0 ? datasets.slice(0, 7).map((d) => Math.max(1, d.rowCount)) : [1, 2, 1.8, 3, 2.6, 3.8, 4]}
          onClick={() => setActiveRoute('explorer')}
        />
        <KpiSparkCard
          label="Consultas Executadas"
          value={formatNumber(totalQueries)}
          delta={`${liveStats.sqlCount} SQL · ${liveStats.pythonCount} Python`}
          accent="violet"
          icon={<TrendingUp className="w-5 h-5" />}
          spark={evolutionSeries.length >= 2 ? evolutionSeries.slice(-7).map((p) => p.valor) : [2, 3, 2.5, 4, 3.5, 5, 6]}
          onClick={() => setActiveRoute('sql')}
        />
        <KpiSparkCard
          label="Relatórios Gerados"
          value={formatNumber(totalReports)}
          delta="PDF / Excel prontos"
          accent="green"
          icon={<BarChart3 className="w-5 h-5" />}
          spark={[1, 1.6, 1.4, 2.4, 2.8, 3.5, Math.max(4, totalReports)]}
          onClick={() => setActiveRoute('reports')}
        />
        <KpiSparkCard
          label="Tempo de Análise"
          value={liveStats.avgDurationSec > 0 ? `${liveStats.avgDurationSec.toFixed(1)}s` : '—'}
          delta={`${totalAiRuns} análise(s) registrada(s)`}
          accent="amber"
          icon={<Clock className="w-5 h-5" />}
          spark={
            traces.length >= 2
              ? traces.slice(0, 7).reverse().map((t) => Math.max(0.5, t.totalDurationMs / 1000))
              : [3.2, 2.9, 3.4, 2.5, 2.8, 2.2, 2.0]
          }
          onClick={() => setActiveRoute('process')}
        />
      </div>

      {/* LINHA 3: Área Principal (Visão Geral + Atividades + Serviços) & Chat com IA Dockado */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Coluna Esquerda (8 cols) */}
        <div className="xl:col-span-8 flex flex-col gap-4 min-w-0">
          {/* Painel VISÃO GERAL */}
          <section className="glass-panel rounded-2xl p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <BarChart3 className="w-4.5 h-4.5 text-brand-orange" aria-hidden="true" />
                <h2 className="font-display text-base sm:text-lg font-bold text-ink">Visão Geral</h2>
              </div>

              <div
                role="group"
                aria-label="Período da visão geral"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-inset border border-line self-start"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={period === opt.id}
                    onClick={() => setPeriod(opt.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      period === opt.id
                        ? 'bg-[#FF8A00] text-[#0B0B0B] font-bold shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Esquerda: Evolução das Consultas */}
              <div className="lg:col-span-7 min-w-0">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-medium text-ink-muted">Evolução das Consultas</p>
                  {latestChartPoint && (
                    <span className="text-[11px] font-mono font-semibold text-brand-orange tabular-nums">
                      Atual: {formatNumber(latestChartPoint.valor)}
                    </span>
                  )}
                </div>

                {evolutionSeries.length > 0 ? (
                  <div className="h-[220px] w-full">
                    <Suspense fallback={<div className="h-full w-full rounded-xl bg-fill-subtle/40 animate-pulse" />}>
                      <OverviewEvolutionChart data={evolutionSeries} />
                    </Suspense>
                  </div>
                ) : (
                  <div className="h-[220px] rounded-xl border border-dashed border-line bg-surface-inset flex flex-col items-center justify-center text-center px-5 gap-3">
                    <p className="text-xs font-medium text-ink">Sem dados de evolução ainda</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveRoute('import')}
                        className="neon-btn px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Importar base
                      </button>
                      <button
                        type="button"
                        onClick={loadDemoData}
                        className="px-3 py-1.5 rounded-lg text-xs border border-line bg-card text-ink-muted hover:text-ink cursor-pointer"
                      >
                        Carregar exemplo
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Direita: Gráfico de Rosca — Por Categoria */}
              <div className="lg:col-span-5 min-w-0">
                <p className="text-xs font-semibold text-ink-muted mb-2">Por Categoria</p>
                {categoryBreakdown.length > 0 ? (
                  <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
                    <div className="relative w-[160px] h-[160px] shrink-0">
                      <Suspense fallback={<div className="h-full w-full rounded-full bg-fill-subtle/40 animate-pulse" />}>
                        <OverviewCategoryDonut data={categoryBreakdown} />
                      </Suspense>
                      <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-display text-lg font-extrabold text-ink tabular-nums">
                        {formatNumber(categoryBreakdown.reduce((acc, c) => acc + c.value, 0))}
                        <span className="text-[10px] font-medium text-ink-subtle">total</span>
                      </span>
                    </div>

                    <ul className="space-y-2 w-full min-w-0">
                      {categoryBreakdown.map((item) => (
                        <li key={item.label} className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="text-ink-muted truncate">{item.label}</span>
                          </span>
                          <span className="font-mono font-semibold text-ink tabular-nums shrink-0">
                            {item.pct}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="h-[180px] rounded-xl border border-dashed border-line bg-surface-inset flex items-center justify-center text-xs text-ink-subtle text-center px-4">
                    Importe uma planilha ou execute análises para ver a distribuição.
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Dupla inferior: Atividades Recentes + Status dos Serviços */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1">
            {/* Atividades Recentes */}
            <section className="glass-panel rounded-2xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3.5">
                  <div className="flex items-center gap-2">
                    <FileBarChart2 className="w-4 h-4 text-brand-orange" aria-hidden="true" />
                    <h2 className="font-display text-sm font-bold text-ink">Atividades Recentes</h2>
                  </div>
                    <button
                      type="button"
                      onClick={() => setActiveRoute('history')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-brand-orange hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Ver todas</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                </div>

                <div className="space-y-2">
                  {recentFeed.length > 0 ? (
                    recentFeed.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setActiveRoute(act.route)}
                        className="w-full flex items-center justify-between gap-3 py-1.5 text-left hover:bg-fill-hover rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${
                              ACTIVITY_COLORS[act.type] ?? ACTIVITY_COLORS.analysis
                            }`}
                          >
                            {act.type === 'sql' ? (
                              <TerminalSquare className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : act.type === 'report' ? (
                              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </span>
                          <p className="text-xs font-medium text-ink truncate" title={act.title}>{act.title}</p>
                        </div>
                        <span className="text-[11px] text-ink-subtle tabular-nums whitespace-nowrap shrink-0">
                          {formatRelativeTime(act.timestamp)}
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="py-6 text-center text-xs text-ink-subtle">
                      Nenhuma atividade registrada ainda nesta sessão.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Status dos Serviços */}
            <section className="glass-panel rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-brand-orange" aria-hidden="true" />
                  <h2 className="font-display text-sm font-bold text-ink">Status dos Serviços</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoute('database')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-orange hover:text-ink transition-colors cursor-pointer"
                >
                  <span>Ver detalhes</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {services.map((svc) => {
                  const Icon = svc.icon;
                  return (
                    <div key={svc.label} className="flex flex-col items-center text-center gap-1.5">
                      <span
                        className={`w-12 h-12 rounded-full border-2 flex items-center justify-center transition-colors ${
                          svc.ok
                            ? 'border-status-success/45 bg-status-success/10 text-status-success'
                            : 'border-status-danger/45 bg-status-danger/10 text-status-danger'
                        }`}
                      >
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </span>
                      <p className="text-[11.5px] font-semibold text-ink truncate w-full">{svc.label}</p>
                      <p
                        className={`text-[10.5px] font-medium truncate w-full ${
                          svc.ok ? 'text-status-success' : 'text-status-danger'
                        }`}
                      >
                        {svc.state}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Coluna Direita (4 cols): Chat com IA Dockado + Banner Explorar Recursos */}
        <div className="xl:col-span-4 flex flex-col gap-4 min-w-0">
          {/* Painel Lateral CHAT COM IA */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-col flex-1 min-h-[410px] max-h-[540px]">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={robotAvatar}
                  alt=""
                  width={40}
                  height={40}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-xl object-cover border border-[#FF8A00]/32 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-ink truncate">Chat com IA</h2>
                  <p className="text-[11px] font-medium text-status-success flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
                    IA Online
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveRoute('chat')}
                  title="Abrir histórico completo do chat"
                  aria-label="Abrir histórico completo do chat"
                  className="w-8 h-8 rounded-lg border border-line bg-surface-inset hover:border-brand-orange/40 text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer transition-colors"
                >
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    createChatSession(backendDatasets[0]?.id);
                    setChatError(null);
                  }}
                  title="Nova conversa"
                  aria-label="Iniciar nova conversa"
                  className="w-8 h-8 rounded-lg border border-line bg-surface-inset hover:border-brand-orange/40 text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Balões de conversa */}
            <div
              ref={chatScrollRef}
              role="log"
              aria-live="polite"
              aria-label="Conversa com a IA"
              className="flex-1 overflow-y-auto py-3 space-y-3 pr-1"
            >
              {chatMessages.length > 0 ? (
                chatMessages.map((msg) => (
                  <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex items-start gap-2'}>
                    {msg.role !== 'user' && (
                      <img
                        src={robotAvatar}
                        alt=""
                        width={28}
                        height={28}
                        className="w-7 h-7 rounded-lg object-cover border border-[#FF8A00]/28 shrink-0 mt-0.5"
                      />
                    )}
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                        msg.role === 'user'
                          ? 'bg-surface-elevated dark:bg-[#24201B] border-[#FF8A00]/28 text-ink'
                          : 'bg-surface-elevated/80 border-line text-ink'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words line-clamp-6">{msg.content}</p>
                      {(() => {
                        const chartAtt = msg.attachments?.find(
                          (a) => a.type === 'chart' && a.chartData && a.chartData.length > 0
                        );
                        if (!chartAtt?.chartData) return null;
                        const pts = chartAtt.chartData.slice(0, 6);
                        return (
                          <div className="mt-2.5 rounded-xl bg-surface-inset/90 border border-line p-2.5">
                            {chartAtt.title && (
                              <p className="text-[11px] font-semibold text-ink mb-1.5">{chartAtt.title}</p>
                            )}
                            <div className="h-[110px] w-full">
                              <Suspense fallback={<div className="h-full w-full rounded-lg bg-fill-subtle/40 animate-pulse" />}>
                                <OverviewChatMiniBar points={pts as { label?: string; primary?: number; [key: string]: unknown }[]} />
                              </Suspense>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ))
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start gap-2">
                    <img
                      src={robotAvatar}
                      alt=""
                      width={28}
                      height={28}
                      className="w-7 h-7 rounded-lg object-cover border border-[#FF8A00]/28 shrink-0 mt-0.5"
                    />
                    <div className="rounded-2xl bg-surface-elevated/85 border border-line px-3.5 py-2.5 text-xs text-ink leading-relaxed">
                      Olá, {firstName}. Estou pronto para analisar suas bases reais, gerar SQL e criar gráficos executivos.
                    </div>
                  </div>
                  <div className="pl-9 flex flex-wrap gap-1.5">
                    {[
                      'Resuma os dados carregados',
                      'Quais são os principais destaques?',
                      'Sugira 3 análises úteis',
                    ].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void handleSendChat(s)}
                        className="text-[11px] px-2.5 py-1.5 rounded-lg border border-line hover:border-[#FF8A00]/38 bg-surface-inset text-ink-muted hover:text-ink transition-colors cursor-pointer text-left"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatSending && (
                <div role="status" className="flex items-center gap-2 text-xs text-brand-orange pl-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Analisando com IA…</span>
                </div>
              )}

              {chatError && (
                <p className="text-[11px] text-status-danger bg-status-danger/10 border border-status-danger/28 rounded-xl px-3 py-2">
                  {chatError}
                </p>
              )}
            </div>

            {/* Campo de digitação + Anexar + Envio Laranja */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="pt-2.5 border-t border-line flex items-center gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={() => setActiveRoute('import')}
                title="Importar ou anexar nova base de dados"
                aria-label="Importar ou anexar nova base de dados"
                className="w-9 h-9 rounded-xl border border-line bg-surface-inset hover:border-brand-orange/40 text-ink-muted hover:text-brand-orange flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <Paperclip className="w-4 h-4" aria-hidden="true" />
              </button>
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Digite sua pergunta…"
                aria-label="Perguntar para a IA"
                name="overview-chat"
                autoComplete="off"
                className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-surface-inset border border-line focus:border-brand-orange/50 text-xs text-ink placeholder:text-ink-subtle focus:outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || chatSending}
                aria-label="Enviar pergunta"
                className="neon-btn w-9 h-9 rounded-xl disabled:opacity-45 text-[#0B0B0B] flex items-center justify-center shrink-0 cursor-pointer transition-[background,opacity]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </section>

          {/* Card inferior de ação — Explorar Recursos */}
          <section className="relative overflow-hidden rounded-2xl border border-[#FF8A00]/22 bg-gradient-to-r from-[#141414] via-[#171717] to-[#21180E] p-4 flex items-center justify-between gap-3 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.85)]">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-xl bg-[#FF8A00]/12 border border-[#FF8A00]/28 flex items-center justify-center shrink-0 text-[#FFB02E]">
                <CloudUpload className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#F5F5F5] leading-tight">
                  Transforme dados em decisões claras
                </p>
                <p className="text-[11px] text-[#A3A3A3] truncate mt-0.5">
                  Multi-IA, SQL, Python e BI no mesmo lugar.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('ai_center')}
              className="neon-btn inline-flex items-center gap-1 h-9 px-3.5 rounded-xl text-[#0B0B0B] text-[11.5px] font-bold transition-[background,box-shadow] shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>Explorar</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
