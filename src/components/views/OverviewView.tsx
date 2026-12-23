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
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePlatform } from '../../context/PlatformContext';
import { fetchAgentTraces } from '../../services/agentsApi';
import { fetchSqlHistory, listDbConnections } from '../../services/databaseApi';
import { fetchPythonHistory } from '../../services/pythonApi';
import { listExecutiveReports } from '../../services/reportsApi';
import { sendChatMessageToGemini } from '../../services/chatApi';
import { ActivityItem, AnalysisTrace, ChatMessage, PublicDbConnection } from '../../types/platform';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '../../utils/formatters';
import heroRobotBackdrop from '../../assets/images/ai_robot_hero_1798025438974.jpg';
import robotAvatar from '../../assets/images/ai_robot_avatar_1798025440147.jpg';

const ACTIVITY_LABELS: Record<string, string> = {
  analysis: 'Análise IA',
  import: 'Arquivo',
  sql: 'SQL',
  python: 'Python',
  report: 'Relatório',
  chat: 'Chat IA',
};

const ACTIVITY_COLORS: Record<string, string> = {
  analysis: 'bg-[#00E5A0]/15 border-[#00E5A0]/45 text-[#00E5A0]',
  report: 'bg-[#8B35FF]/18 border-[#8B35FF]/45 text-[#B483FF]',
  sql: 'bg-[#087BFF]/18 border-[#087BFF]/45 text-[#4EA4FF]',
  python: 'bg-[#FFB020]/15 border-[#FFB020]/45 text-[#FFB020]',
  import: 'bg-[#00D9FF]/15 border-[#00D9FF]/45 text-[#00D9FF]',
  chat: 'bg-[#00D9FF]/15 border-[#00D9FF]/45 text-[#00D9FF]',
};

const DONUT_COLORS = ['#087BFF', '#8B35FF', '#00D9FF', '#00E5A0', '#FFB020'];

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
          <stop offset="0%" stopColor={color} stopOpacity="0.42" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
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
  { color: string; border: string; iconBg: string; deltaText: string; bg: string }
> = {
  cyan: {
    color: '#00D9FF',
    border: 'border-[#00D9FF]/45 dark:border-[#00D9FF]/45',
    iconBg: 'text-[#007A93] dark:text-[#00D9FF]',
    deltaText: 'text-[#00707F] dark:text-[#00E5A0]',
    bg: 'dark:bg-gradient-to-br dark:from-[#082442]/92 dark:via-[#0B1B36]/92 dark:to-[#07152D]/95 bg-white/95',
  },
  violet: {
    color: '#8B35FF',
    border: 'border-[#8B35FF]/45 dark:border-[#8B35FF]/50',
    iconBg: 'text-[#641BFF] dark:text-[#A968FF]',
    deltaText: 'text-[#641BFF] dark:text-[#B483FF]',
    bg: 'dark:bg-gradient-to-br dark:from-[#1B1345]/92 dark:via-[#0E1B3A]/92 dark:to-[#0A142D]/95 bg-white/95',
  },
  green: {
    color: '#00E5A0',
    border: 'border-[#00E5A0]/45 dark:border-[#00E5A0]/45',
    iconBg: 'text-[#00754F] dark:text-[#00E5A0]',
    deltaText: 'text-[#00754F] dark:text-[#00E5A0]',
    bg: 'dark:bg-gradient-to-br dark:from-[#072C34]/92 dark:via-[#0B1C34]/92 dark:to-[#08152B]/95 bg-white/95',
  },
  amber: {
    color: '#FFB020',
    border: 'border-[#FFB020]/45 dark:border-[#FFB020]/45',
    iconBg: 'text-[#8A5A00] dark:text-[#FFB020]',
    deltaText: 'text-[#8A5A00] dark:text-[#FFB020]',
    bg: 'dark:bg-gradient-to-br dark:from-[#2C1F14]/90 dark:via-[#111C34]/92 dark:to-[#0B162D]/95 bg-white/95',
  },
};

const KpiSparkCard: React.FC<KpiCardProps> = ({ label, value, delta, accent, icon, spark, onClick }) => {
  const s = KPI_STYLE[accent];
  const gradId = React.useId().replace(/:/g, '');
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden rounded-2xl border p-4 sm:p-5 text-left transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 cursor-pointer backdrop-blur-xl shadow-[0_14px_34px_-18px_rgba(2,8,23,0.7)] ${s.bg} ${s.border}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`${s.iconBg} shrink-0 drop-shadow-[0_0_10px_currentColor]`}>{icon}</span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-ink-muted truncate">{label}</p>
            <p className="mt-1 font-display text-[28px] font-extrabold text-ink tabular-nums leading-none tracking-tight">
              {value}
            </p>
          </div>
        </div>
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-2">
        <span className={`text-[11.5px] font-semibold tabular-nums truncate ${s.deltaText}`}>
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
  const [dbConnections, setDbConnections] = useState<PublicDbConnection[]>([]);
  const [traces, setTraces] = useState<AnalysisTrace[]>([]);
  const [liveStats, setLiveStats] = useState({
    sqlCount: 0,
    aiTracesCount: 0,
    pythonCount: 0,
    reportsCount: 0,
    avgDurationSec: 0,
    loaded: false,
  });
  const [liveActivities, setLiveActivities] = useState<ActivityItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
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

      setTraces(traceList);
      setDbConnections(dbList);

      const totalDur = traceList.reduce((acc, t) => acc + (t.totalDurationMs || 0), 0);
      const avgSec = traceList.length > 0 ? totalDur / traceList.length / 1000 : 0;

      setLiveStats({
        sqlCount: sqlList.length,
        aiTracesCount: traceList.length,
        pythonCount: pyList.length,
        reportsCount: repList.length,
        avgDurationSec: avgSec,
        loaded: true,
      });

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
      setLiveActivities(merged);
    });
    return () => {
      active = false;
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
        <section className="group/hero relative overflow-hidden rounded-2xl border border-[#00D9FF]/35 shadow-[0_24px_56px_-22px_rgba(8,123,255,0.45)] min-h-[250px] flex flex-col justify-center">
          {!heroImgFailed && (
            <img
              src={activeHeroImg}
              alt="Robô humanoide futurista DATA AI AGENT"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              fetchPriority="high"
              className="absolute inset-0 w-full h-full object-cover object-right transition-transform duration-700 ease-out group-hover/hero:scale-[1.02]"
            />
          )}

          {/* Scrim para leitura cristalina sem esconder a robô */}
          <div
            className="absolute inset-0"
            style={{
              background: isDark
                ? 'linear-gradient(95deg, rgba(2,8,23,0.94) 0%, rgba(6,17,38,0.82) 38%, rgba(6,17,38,0.22) 66%, rgba(2,8,23,0.12) 100%)'
                : 'linear-gradient(95deg, rgba(6,17,38,0.90) 0%, rgba(6,17,38,0.72) 40%, rgba(6,17,38,0.18) 68%, rgba(6,17,38,0.08) 100%)',
            }}
            aria-hidden="true"
          />

          {/* Linha luminosa superior */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-[#00D9FF]/70 via-[#087BFF]/45 to-[#8B35FF]/60"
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
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#020817]/70 hover:bg-[#020817]/90 border border-[#00D9FF]/35 text-[11px] font-medium text-white backdrop-blur-md cursor-pointer transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#00D9FF] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#020817]"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#00D9FF]" aria-hidden="true" />
              <span>{settings.heroImageUrl ? 'Trocar imagem' : 'Personalizar'}</span>
            </label>
            {settings.heroImageUrl && (
              <button
                type="button"
                onClick={handleHeroImageReset}
                title="Restaurar robô padrão"
                aria-label="Restaurar robô padrão"
                className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-[#020817]/70 hover:bg-rose-950/80 border border-white/20 text-white cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="relative z-10 p-6 sm:p-7 max-w-[560px]">
            <p className="text-base sm:text-lg font-medium text-white/95 flex items-center gap-2">
              <span aria-hidden="true">👋</span>
              <span>Olá, {firstName}!</span>
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl xl:text-[42px] font-extrabold tracking-tight leading-[1.06]">
              <span className="text-white">DATA </span>
              <span className="text-[#00D9FF] drop-shadow-[0_0_22px_rgba(0,217,255,0.55)]">
                AI AGENT
              </span>
            </h1>
            <p className="mt-2 text-sm sm:text-[15px] font-medium text-white/90">
              Seu agente <span className="text-[#00D9FF]">inteligente de</span> análise de dados
            </p>
            <p className="mt-2 text-xs sm:text-[13.5px] text-[#CBD8EE] leading-relaxed max-w-md">
              Converse com seus dados, crie análises, visualize informações e tome decisões com o poder da IA.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setNewAnalysisModalOpen(true)}
                className="neon-btn inline-flex items-center gap-2 h-10 px-5 rounded-xl text-sm font-semibold text-white cursor-pointer transition"
              >
                <Sparkles className="w-4 h-4" />
                <span>Começar agora</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* 2 Status Cards à Direita */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-4">
          <button
            type="button"
            onClick={() => setActiveRoute('database')}
            className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center gap-3.5 text-left cursor-pointer border-[#00D9FF]/40 bg-gradient-to-br from-[#0B2342]/92 to-[#07152E]/95"
          >
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                backendError
                  ? 'bg-[#FF4560]/20 border border-[#FF4560]/60 text-[#FF4560] shadow-[0_0_18px_-4px_rgba(255,69,96,0.7)]'
                  : 'bg-[#00E5A0] text-[#04231A] shadow-[0_0_20px_-2px_rgba(0,229,160,0.75)]'
              }`}
            >
              <CheckCircle2 className="w-6 h-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-[#00E5A0] truncate">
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
            className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3 text-left cursor-pointer border-[#8B35FF]/40 disabled:opacity-75"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full bg-gradient-to-br from-[#087BFF] to-[#8B35FF] flex items-center justify-center shrink-0 text-white shadow-[0_0_18px_-2px_rgba(139,53,255,0.7)]">
                <Zap className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[12px] text-ink-muted">Última Atualização</p>
                <p className="mt-0.5 text-xs font-bold text-ink tabular-nums truncate">
                  {formattedLastUpdate}
                </p>
              </div>
            </div>
            <RefreshCw
              className={`w-4 h-4 text-[#00D9FF] shrink-0 ${backendLoading ? 'animate-spin' : ''}`}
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
          icon={<Database className="w-7 h-7" />}
          spark={datasets.length > 0 ? datasets.slice(0, 7).map((d) => Math.max(1, d.rowCount)) : [1, 2, 1.8, 3, 2.6, 3.8, 4]}
          onClick={() => setActiveRoute('explorer')}
        />
        <KpiSparkCard
          label="Consultas Executadas"
          value={formatNumber(totalQueries)}
          delta={`${liveStats.sqlCount} SQL · ${liveStats.pythonCount} Python`}
          accent="violet"
          icon={<TrendingUp className="w-7 h-7" />}
          spark={evolutionSeries.length >= 2 ? evolutionSeries.slice(-7).map((p) => p.valor) : [2, 3, 2.5, 4, 3.5, 5, 6]}
          onClick={() => setActiveRoute('sql')}
        />
        <KpiSparkCard
          label="Relatórios Gerados"
          value={formatNumber(totalReports)}
          delta="PDF / Excel prontos"
          accent="green"
          icon={<BarChart3 className="w-7 h-7" />}
          spark={[1, 1.6, 1.4, 2.4, 2.8, 3.5, Math.max(4, totalReports)]}
          onClick={() => setActiveRoute('reports')}
        />
        <KpiSparkCard
          label="Tempo de Análise"
          value={liveStats.avgDurationSec > 0 ? `${liveStats.avgDurationSec.toFixed(1)}s` : '—'}
          delta={`${totalAiRuns} análise(s) registrada(s)`}
          accent="amber"
          icon={<Clock className="w-7 h-7" />}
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
          <section className="glass-panel rounded-2xl p-5 border-[#00D9FF]/35">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <BarChart3 className="w-5 h-5 text-[#8B35FF]" />
                <h2 className="font-display text-lg font-bold text-ink">Visão Geral</h2>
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
                        ? 'bg-gradient-to-r from-[#087BFF] to-[#00B8F5] text-white shadow-[0_0_14px_-4px_rgba(0,217,255,0.65)]'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              {/* Esquerda: Evolução das Consultas */}
              <div className="lg:col-span-7 min-w-0">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-semibold text-ink-muted">Evolução das Consultas</p>
                  {latestChartPoint && (
                    <span className="text-[11px] font-mono font-bold text-[#00D9FF] tabular-nums">
                      Atual: {formatNumber(latestChartPoint.valor)}
                    </span>
                  )}
                </div>

                {evolutionSeries.length > 0 ? (
                  <div className="h-[220px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={evolutionSeries}
                        margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                        accessibilityLayer
                      >
                        <defs>
                          <linearGradient id="overviewCyanArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#00D9FF" stopOpacity={0.38} />
                            <stop offset="95%" stopColor="#087BFF" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--chart-grid)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          stroke="var(--chart-axis)"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="var(--chart-axis)"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => formatCompactNumber(Number(v))}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'var(--chart-tooltip-bg)',
                            borderColor: 'var(--border-strong)',
                            borderRadius: '12px',
                            color: 'var(--text-primary)',
                            fontSize: '12px',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="valor"
                          name="Consultas / Valor"
                          stroke="#00D9FF"
                          strokeWidth={2.6}
                          fill="url(#overviewCyanArea)"
                          dot={{ r: 3.5, fill: '#00D9FF', stroke: 'var(--chart-dot-stroke)', strokeWidth: 2 }}
                          activeDot={{ r: 5.5, fill: 'var(--chart-dot-stroke)', stroke: '#00D9FF', strokeWidth: 2.5 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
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
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart accessibilityLayer>
                          <Pie
                            data={categoryBreakdown}
                            dataKey="value"
                            nameKey="label"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={72}
                            paddingAngle={3}
                            stroke="none"
                          >
                            {categoryBreakdown.map((entry) => (
                              <Cell key={entry.label} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'var(--chart-tooltip-bg)',
                              borderColor: 'rgba(139,53,255,0.45)',
                              borderRadius: '10px',
                              color: 'var(--text-primary)',
                              fontSize: '12px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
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
                              style={{ backgroundColor: item.color, boxShadow: `0 0 8px ${item.color}` }}
                            />
                            <span className="text-ink-muted truncate">{item.label}</span>
                          </span>
                          <span className="font-mono font-bold text-ink tabular-nums shrink-0">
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
            <section className="glass-panel rounded-2xl p-5 flex flex-col justify-between border-[#00D9FF]/25">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3.5">
                  <div className="flex items-center gap-2">
                    <FileBarChart2 className="w-4 h-4 text-[#00D9FF]" />
                    <h2 className="font-display text-sm font-bold text-ink">Atividades Recentes</h2>
                  </div>
                    <button
                      type="button"
                      onClick={() => setActiveRoute('history')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#00D9FF] hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Ver todas</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                </div>

                <div className="space-y-2.5">
                  {recentFeed.length > 0 ? (
                    recentFeed.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setActiveRoute(act.route)}
                        className="w-full flex items-center justify-between gap-3 py-1.5 text-left hover:bg-fill-hover rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${
                              ACTIVITY_COLORS[act.type] ?? ACTIVITY_COLORS.analysis
                            }`}
                          >
                            {act.type === 'sql' ? (
                              <TerminalSquare className="w-3.5 h-3.5" />
                            ) : act.type === 'report' ? (
                              <BarChart3 className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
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
            <section className="glass-panel rounded-2xl p-5 flex flex-col justify-between border-[#00D9FF]/25">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#00D9FF]" />
                  <h2 className="font-display text-sm font-bold text-ink">Status dos Serviços</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoute('database')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#00D9FF] hover:text-ink transition-colors cursor-pointer"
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
                        className={`w-12 h-12 rounded-full border-[3px] flex items-center justify-center transition-colors ${
                          svc.ok
                            ? 'border-[#00E5A0] bg-[#00E5A0]/12 text-[#00E5A0] shadow-[0_0_16px_-4px_rgba(0,229,160,0.75)]'
                            : 'border-[#FF4560] bg-[#FF4560]/12 text-[#FF4560] shadow-[0_0_16px_-4px_rgba(255,69,96,0.75)]'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      <p className="text-[11.5px] font-semibold text-ink truncate w-full">{svc.label}</p>
                      <p
                        className={`text-[10.5px] font-medium truncate w-full ${
                          svc.ok ? 'text-[#00A876] dark:text-[#00E5A0]' : 'text-[#FF4560]'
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
          <section className="glass-panel rounded-2xl p-4 flex flex-col flex-1 min-h-[410px] max-h-[540px] border-[#00D9FF]/35">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={robotAvatar}
                  alt=""
                  width={40}
                  height={40}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-xl object-cover border border-[#00D9FF]/50 shadow-[0_0_16px_-4px_rgba(0,217,255,0.65)] shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-ink truncate">Chat com IA</h2>
                  <p className="text-[11px] font-medium text-[#00A876] dark:text-[#00E5A0] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00E5A0] shadow-[0_0_6px_#00E5A0]" />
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
                  className="w-8 h-8 rounded-lg border border-line bg-surface-inset hover:border-brand-cyan/45 text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer transition-colors"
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
                  className="w-8 h-8 rounded-lg border border-line bg-surface-inset hover:border-brand-cyan/45 text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer transition-colors"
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
                        className="w-7 h-7 rounded-lg object-cover border border-[#00D9FF]/40 shrink-0 mt-0.5"
                      />
                    )}
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-br from-[#087BFF]/35 to-[#132744]/95 border-[#087BFF]/55 text-white'
                          : 'bg-surface-elevated/90 border-line text-ink'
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
                          <div className="mt-2.5 rounded-xl bg-surface-inset/90 border border-[#00D9FF]/25 p-2.5">
                            {chartAtt.title && (
                              <p className="text-[11px] font-semibold text-ink mb-1.5">{chartAtt.title}</p>
                            )}
                            <div className="h-[110px] w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={pts} accessibilityLayer>
                                  <XAxis dataKey="label" fontSize={10} stroke="#A8B7D0" tickLine={false} axisLine={false} />
                                  <Bar dataKey="primary" radius={[4, 4, 0, 0]}>
                                    {pts.map((_, i) => (
                                      <Cell key={i} fill={i % 2 === 0 ? '#087BFF' : '#8B35FF'} />
                                    ))}
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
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
                      className="w-7 h-7 rounded-lg object-cover border border-[#00D9FF]/40 shrink-0 mt-0.5"
                    />
                    <div className="rounded-2xl bg-surface-elevated/90 border border-line px-3.5 py-2.5 text-xs text-ink leading-relaxed">
                      Olá, {firstName}! Estou pronto para analisar suas bases reais, gerar SQL e criar gráficos executivos.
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
                        className="text-[11px] px-2.5 py-1.5 rounded-lg border border-[#00D9FF]/30 bg-[#087BFF]/10 text-brand-cyan hover:bg-[#087BFF]/22 transition-colors cursor-pointer text-left"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatSending && (
                <div role="status" className="flex items-center gap-2 text-xs text-brand-cyan pl-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Analisando com IA…</span>
                </div>
              )}

              {chatError && (
                <p className="text-[11px] text-[#FF4560] bg-[#FF4560]/10 border border-[#FF4560]/30 rounded-xl px-3 py-2">
                  {chatError}
                </p>
              )}
            </div>

            {/* Campo de digitação + Anexar + Envio Violeta */}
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
                className="w-9 h-9 rounded-xl border border-line bg-surface-inset hover:border-brand-cyan/45 text-ink-muted hover:text-brand-cyan flex items-center justify-center shrink-0 cursor-pointer transition-colors"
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
                className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-surface-inset border border-line focus:border-brand-cyan/60 text-xs text-ink placeholder:text-ink-subtle focus:outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || chatSending}
                aria-label="Enviar pergunta"
                className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#8B35FF] to-[#641BFF] hover:brightness-110 disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-[0_0_16px_-4px_rgba(139,53,255,0.75)] transition-[filter,opacity]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </section>

          {/* Card inferior de ação — Explorar Recursos */}
          <section className="relative overflow-hidden rounded-2xl border border-[#8B35FF]/45 bg-gradient-to-r from-[#13194B]/92 via-[#0C214A]/92 to-[#2B175E]/92 p-4 flex items-center justify-between gap-3 shadow-[0_14px_34px_-18px_rgba(139,53,255,0.65)]">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-[#00D9FF]/15 border border-[#00D9FF]/45 flex items-center justify-center shrink-0 text-[#00D9FF] shadow-[0_0_18px_-4px_rgba(0,217,255,0.65)]">
                <CloudUpload className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white leading-tight">
                  Transforme seus dados em insights poderosos!
                </p>
                <p className="text-[11px] text-[#A8B7D0] truncate mt-0.5">
                  Multi-IA, SQL, Python e BI no mesmo lugar.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('ai_center')}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#087BFF] text-[#020817] text-[11.5px] font-bold hover:brightness-110 transition-[filter] shrink-0 cursor-pointer whitespace-nowrap shadow-[0_0_18px_-4px_rgba(0,217,255,0.65)]"
            >
              <span>Explorar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
