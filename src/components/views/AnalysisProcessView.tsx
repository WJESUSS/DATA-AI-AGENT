import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { renderInlineMarkdown } from '../../utils/inlineMarkdown';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Database,
  FileSearch,
  GitBranch,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Workflow,
  XCircle,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  deleteAgentTrace,
  fetchAgentsStatus,
  fetchAgentTraces,
  retryAgentTrace,
  runMultiAgentAnalysis,
  AgentsStatusResponse,
} from '../../services/agentsApi';
import {
  AgentLogEntry,
  AgentRoleId,
  AgentStepRecord,
  AnalysisTrace,
  StepStatus,
} from '../../types/platform';
import { formatNumber, formatRelativeTime } from '../../utils/formatters';
import {
  Button,
  CodeBlock,
  EmptyState,
  ErrorBanner,
  Modal,
  Panel,
  SectionHeader,
} from '../ui/Primitives';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsPieChart,
} from '../charts/AnalyticsCharts';

const AGENT_META: Record<
  AgentRoleId,
  { label: string; shortLabel: string; icon: React.FC<{ className?: string }>; color: string }
> = {
  orchestrator: {
    label: 'Agente Orquestrador',
    shortLabel: 'Orquestrador',
    icon: GitBranch,
    color: 'text-brand-blue',
  },
  sql_agent: {
    label: 'Agente SQL',
    shortLabel: 'SQL',
    icon: Database,
    color: 'text-brand-blue',
  },
  python_agent: {
    label: 'Agente Python',
    shortLabel: 'Python',
    icon: Code2,
    color: 'text-brand-purple',
  },
  viz_agent: {
    label: 'Agente Visualização',
    shortLabel: 'Visualização',
    icon: BarChart3,
    color: 'text-brand-purple',
  },
  analyst_agent: {
    label: 'Agente Analista',
    shortLabel: 'Analista',
    icon: ShieldCheck,
    color: 'text-status-success',
  },
};

const TOOL_DISPLAY_NAMES: Record<string, string> = {
  get_dataset_metadata: 'Metadados da base',
  get_descriptive_statistics: 'Estatísticas descritivas (Pandas)',
  aggregate_data: 'Agrupamento / ranking (Pandas)',
  analyze_time_series: 'Análise de série temporal',
  detect_data_quality_issues: 'Auditoria de qualidade',
  filter_and_preview_rows: 'Filtro de registros',
  compute_correlations: 'Correlação de Pearson',
  sqlite_readonly_engine: 'SQLite somente leitura',
  chart_spec_builder: 'Construtor de especificação gráfica',
  consistency_verifier: 'Auditor de consistência',
};

const STATUS_STYLE: Record<StepStatus, { label: string; className: string }> = {
  completed: { label: 'Concluída', className: 'text-status-success' },
  retried: { label: 'Reexecutada', className: 'text-brand-blue' },
  skipped: { label: 'Dispensada', className: 'text-ink-subtle' },
  failed: { label: 'Falha', className: 'text-status-danger' },
};

const TRACE_STATUS_STYLE: Record<AnalysisTrace['status'], { label: string; className: string }> = {
  completed: { label: 'Concluída', className: 'text-status-success' },
  partial: { label: 'Parcial', className: 'text-status-warning' },
  failed: { label: 'Falha', className: 'text-status-danger' },
};

const LOG_LEVEL_STYLE: Record<AgentLogEntry['level'], { label: string; className: string }> = {
  info: { label: 'INFO', className: 'text-ink-muted' },
  success: { label: 'OK', className: 'text-status-success' },
  warn: { label: 'AVISO', className: 'text-status-warning' },
  error: { label: 'ERRO', className: 'text-status-danger' },
};

function formatTimeOnly(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-sm text-ink leading-relaxed">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        const renderInline = renderInlineMarkdown;

        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="text-sm font-semibold text-ink pt-1.5">
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="text-[15px] font-semibold text-ink pt-2">
              {renderInline(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-2 w-1 h-1 rounded-full bg-brand-blue shrink-0" />
              <p>{renderInline(line.slice(2))}</p>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

const StepCard: React.FC<{ step: AgentStepRecord; index: number }> = ({ step, index }) => {
  const [expanded, setExpanded] = useState(false);
  const meta = AGENT_META[step.agent] || AGENT_META.orchestrator;
  const Icon = meta.icon;
  const st = STATUS_STYLE[step.status];
  const hasPayload = Boolean(step.inputPreview || step.outputPreview || step.error);

  return (
    <div className="rounded-xl bg-surface-inset border border-line overflow-hidden">
      <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-card border border-line flex items-center justify-center shrink-0 mt-0.5">
            <Icon className={`w-4 h-4 ${meta.color}`} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-[11px] text-ink-subtle tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="text-xs font-semibold text-ink">{step.agentName}</span>
              <span className="text-xs text-ink-subtle">·</span>
              <span className="text-xs text-ink">{step.title}</span>
            </div>
            <p className="mt-1 text-xs text-ink-muted leading-relaxed">{step.summary}</p>
            {step.toolsUsed.length > 0 && (
              <p className="mt-1.5 text-[11px] text-ink-subtle">
                Ferramenta{step.toolsUsed.length > 1 ? 's' : ''}:{' '}
                <span className="text-ink-muted font-mono">
                  {step.toolsUsed.map((t) => TOOL_DISPLAY_NAMES[t] || t).join(', ')}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pl-11 sm:pl-0">
          <div className="text-right">
            <p className={`text-xs font-medium ${st.className}`}>{st.label}</p>
            <p className="text-[11px] text-ink-subtle tabular-nums">
              {formatNumber(step.durationMs)} ms
            </p>
          </div>
          {hasPayload && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-fill-subtle cursor-pointer"
              aria-label={expanded ? 'Ocultar detalhes técnicos' : 'Ver detalhes técnicos'}
            >
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {expanded && hasPayload && (
        <div className="px-4 pb-4 pt-2 border-t border-line space-y-3 bg-surface-inset">
          {step.error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-status-danger font-mono">
              {step.error}
            </div>
          )}
          {step.inputPreview !== undefined && (
            <CodeBlock
              title="Entrada estruturada"
              language="json"
              code={JSON.stringify(step.inputPreview, null, 2)}
            />
          )}
          {step.outputPreview !== undefined && (
            <CodeBlock
              title="Saída real obtida"
              language="json"
              code={JSON.stringify(step.outputPreview, null, 2)}
            />
          )}
        </div>
      )}
    </div>
  );
};

export const AnalysisProcessView: React.FC = () => {
  const {
    backendDatasets,
    activeExplorerDatasetId,
    setActiveExplorerDatasetId,
    activeTraceId,
    setActiveTraceId,
    setActiveRoute,
    logActivity,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const [statusInfo, setStatusInfo] = useState<AgentsStatusResponse | null>(null);
  const [traces, setTraces] = useState<AnalysisTrace[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [selectedDsId, setSelectedDsId] = useState(
    activeExplorerDatasetId || backendDatasets[0]?.id || ''
  );

  const [retryModalOpen, setRetryModalOpen] = useState(false);
  const [retryGuidance, setRetryGuidance] = useState('');

  const [logLevelFilter, setLogLevelFilter] = useState<'all' | AgentLogEntry['level']>('all');
  const [logAgentFilter, setLogAgentFilter] = useState<'all' | AgentRoleId>('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [status, list] = await Promise.all([fetchAgentsStatus(), fetchAgentTraces()]);
      setStatusInfo(status);
      setTraces(list);
      setActiveTraceId(
        activeTraceId && list.some((t) => t.id === activeTraceId)
          ? activeTraceId
          : list[0]?.id || ''
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao carregar os registros do processo multiagente.'
      );
    } finally {
      setLoading(false);
    }
  }, [activeTraceId, setActiveTraceId]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedDsId && backendDatasets.length > 0) {
      setSelectedDsId(activeExplorerDatasetId || backendDatasets[0].id);
    } else if (
      selectedDsId &&
      backendDatasets.length > 0 &&
      !backendDatasets.some((d) => d.id === selectedDsId)
    ) {
      setSelectedDsId(backendDatasets[0].id);
    }
  }, [backendDatasets, activeExplorerDatasetId, selectedDsId]);

  const activeTrace = useMemo(
    () => traces.find((t) => t.id === activeTraceId) || traces[0],
    [traces, activeTraceId]
  );

  const filteredLogs = useMemo(() => {
    if (!activeTrace) return [];
    return activeTrace.logs.filter((entry) => {
      if (logLevelFilter !== 'all' && entry.level !== logLevelFilter) return false;
      if (logAgentFilter !== 'all' && entry.agent !== logAgentFilter) return false;
      return true;
    });
  }, [activeTrace, logLevelFilter, logAgentFilter]);

  const handleRunNewAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) {
      setError('Digite uma pergunta para o Agente Orquestrador.');
      return;
    }

    setError(null);
    setRunning(true);
    setSystemStatus('processing');
    try {
      const { trace } = await runMultiAgentAnalysis({
        question: q,
        datasetId: selectedDsId || undefined,
        syncChat: false,
      });
      setTraces((prev) => [trace, ...prev.filter((t) => t.id !== trace.id)]);
      setActiveTraceId(trace.id);
      setQuestion('');
      logActivity({
        type: 'analysis',
        title: 'Análise multiagente executada',
        description: `${trace.datasetName ? trace.datasetName + ' · ' : ''}${q.slice(0, 56)}`,
        route: 'process',
      });
      pushToast({
        type: trace.status === 'failed' ? 'error' : 'success',
        title: 'Processo concluído',
        message: `${trace.steps.filter((s) => s.status !== 'skipped').length} etapas executadas em ${(trace.totalDurationMs / 1000).toFixed(1)}s.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao executar análise multiagente.');
    } finally {
      setRunning(false);
      setSystemStatus('online');
    }
  };

  const handleConfirmRetry = async () => {
    if (!activeTrace) return;
    setError(null);
    setRetrying(true);
    setSystemStatus('processing');
    try {
      const newTrace = await retryAgentTrace(activeTrace.id, retryGuidance.trim() || undefined);
      setTraces((prev) => [newTrace, ...prev.filter((t) => t.id !== newTrace.id)]);
      setActiveTraceId(newTrace.id);
      setRetryModalOpen(false);
      setRetryGuidance('');
      pushToast({
        type: 'success',
        title: 'Nova execução concluída',
        message: 'O Agente Orquestrador replanejou e executou novamente a análise.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao reexecutar a análise.');
    } finally {
      setRetrying(false);
      setSystemStatus('online');
    }
  };

  const handleDeleteTrace = async (id: string) => {
    try {
      await deleteAgentTrace(id);
      setTraces((prev) => {
        const next = prev.filter((t) => t.id !== id);
        if (activeTraceId === id) {
          setActiveTraceId(next[0]?.id || '');
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir esta execução.');
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Processo da IA"
        icon={<Workflow className="w-6 h-6" />}
        accent="cyan"
        description="Auditoria completa do fluxo entre Orquestrador, Agente SQL, Agente Python, Agente Visualização e Agente Analista com logs reais e reexecução controlada."
        action={
          <Button variant="secondary" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </Button>
        }
      />

      {statusInfo && !statusInfo.configured && (
        <ErrorBanner message="A variável GEMINI_API_KEY não está configurada no servidor. Configure a chave em Settings > Secrets para executar os agentes." />
      )}

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* Barra rápida para disparar nova análise multiagente diretamente */}
      <Panel className="p-4">
        <form onSubmit={handleRunNewAnalysis} className="flex flex-col lg:flex-row gap-3">
          <select
            value={selectedDsId}
            onChange={(e) => {
              setSelectedDsId(e.target.value);
              setActiveExplorerDatasetId(e.target.value);
            }}
            disabled={backendDatasets.length === 0 || running}
            aria-label="Base de dados para análise"
            className="h-10 px-3 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue lg:w-[230px] shrink-0 disabled:opacity-50"
          >
            {backendDatasets.length === 0 ? (
              <option value="">Nenhuma base importada</option>
            ) : (
              backendDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({formatNumber(d.profile.rowCount)})
                </option>
              ))
            )}
          </select>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Envie uma pergunta para o Agente Orquestrador coordenar SQL, Python, Visualização e Analista..."
            className="flex-1 h-10 px-3.5 rounded-lg bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
          />
          <Button type="submit" loading={running} className="h-10">
            <Play className="w-4 h-4" />
            <span>Executar agentes</span>
          </Button>
        </form>
      </Panel>

      {backendDatasets.length === 0 && traces.length === 0 ? (
        <EmptyState
          icon={<Workflow className="w-5 h-5" />}
          title="Nenhuma base real carregada"
          description="Importe um arquivo CSV, XLSX ou XLS para acompanhar o planejamento do Orquestrador, consultas SQL reais, cálculos Pandas, gráficos e auditoria do Analista."
          action={
            <Button onClick={() => setActiveRoute('import')}>
              <Upload className="w-4 h-4" />
              <span>Importar dados</span>
            </Button>
          }
        />
      ) : loading ? (
        <Panel className="p-8 text-center text-sm text-ink-muted">
          Carregando histórico de execuções multiagente...
        </Panel>
      ) : traces.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="w-5 h-5" />}
          title="Nenhuma execução registrada ainda"
          description="Envie uma pergunta acima ou pelo Chat com IA para inspecionar cada etapa real, ferramentas utilizadas, resultados e logs estruturados."
          action={
            <Button variant="secondary" onClick={() => setActiveRoute('chat')}>
              <span>Ir para Chat com IA</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Coluna esquerda: lista de execuções */}
          <Panel className="lg:col-span-3 overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <p className="text-xs font-semibold text-ink">Execuções</p>
              <span className="text-[11px] text-ink-subtle tabular-nums">{traces.length}</span>
            </div>
            <div className="max-h-[760px] overflow-y-auto divide-y divide-line">
              {traces.map((tr) => {
                const isActive = activeTrace?.id === tr.id;
                const ts = TRACE_STATUS_STYLE[tr.status];
                return (
                  <div
                    key={tr.id}
                    className={`group px-3.5 py-3 flex items-start justify-between gap-2 transition-colors ${
                      isActive ? 'bg-brand-blue/[0.08]' : 'hover:bg-fill-subtle'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTraceId(tr.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-ink line-clamp-2 leading-snug">
                        {tr.question}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className={ts.className}>{ts.label}</span>
                        <span className="text-ink-subtle tabular-nums">
                          {(tr.totalDurationMs / 1000).toFixed(1)}s
                        </span>
                        {tr.retryCount > 0 && (
                          <span className="text-brand-blue tabular-nums">
                            {tr.retryCount}x reexec.
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10.5px] text-ink-subtle tabular-nums">
                        {tr.datasetName ? `${tr.datasetName} · ` : ''}
                        {formatRelativeTime(tr.createdAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTrace(tr.id)}
                      aria-label="Excluir execução"
                      className="opacity-0 group-hover:opacity-100 p-1 text-ink-subtle hover:text-status-danger transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </Panel>

          {/* Área principal: detalhes da execução selecionada */}
          {activeTrace && (
            <div className="lg:col-span-9 space-y-5 min-w-0">
              {/* 1. Pergunta recebida + resumo + ação de nova execução */}
              <Panel className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink-muted">Pergunta recebida</p>
                    <h2 className="mt-1 text-lg font-semibold text-ink leading-snug">
                      {activeTrace.question}
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted tabular-nums">
                      <span className={TRACE_STATUS_STYLE[activeTrace.status].className}>
                        Status: {TRACE_STATUS_STYLE[activeTrace.status].label}
                      </span>
                      {activeTrace.datasetName && <span>Base: {activeTrace.datasetName}</span>}
                      <span>Duração: {(activeTrace.totalDurationMs / 1000).toFixed(2)}s</span>
                      <span>Reexecuções: {activeTrace.retryCount}</span>
                      <span>Modelo: {activeTrace.model}</span>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRetryModalOpen(true)}
                    disabled={running || retrying}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Solicitar nova execução</span>
                  </Button>
                </div>

                {/* Planejamento do Agente Orquestrador */}
                {activeTrace.plan && (
                  <div className="mt-5 pt-4 border-t border-line space-y-3">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-brand-blue" />
                      <h3 className="text-sm font-semibold text-ink">
                        Planejamento do Agente Orquestrador
                      </h3>
                    </div>
                    <p className="text-sm text-ink leading-relaxed">
                      <strong className="text-ink font-medium">Intenção:</strong>{' '}
                      {activeTrace.plan.intent}
                    </p>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      {activeTrace.plan.rationale}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div className="p-3 rounded-lg bg-surface-inset border border-line">
                        <p className="text-[11px] text-ink-subtle">Agente SQL</p>
                        <p className="mt-0.5 text-xs font-medium text-ink">
                          {activeTrace.plan.requiresSql ? 'Acionado' : 'Dispensado'}
                        </p>
                        {activeTrace.plan.sqlGoal && (
                          <p className="mt-1 text-[11px] text-ink-muted line-clamp-2">
                            {activeTrace.plan.sqlGoal}
                          </p>
                        )}
                      </div>
                      <div className="p-3 rounded-lg bg-surface-inset border border-line">
                        <p className="text-[11px] text-ink-subtle">Agente Python</p>
                        <p className="mt-0.5 text-xs font-medium text-ink">
                          {activeTrace.plan.requiresPython
                            ? TOOL_DISPLAY_NAMES[activeTrace.plan.pythonTool || ''] ||
                              activeTrace.plan.pythonTool ||
                              'Acionado'
                            : 'Dispensado'}
                        </p>
                        {activeTrace.plan.pythonGoal && (
                          <p className="mt-1 text-[11px] text-ink-muted line-clamp-2">
                            {activeTrace.plan.pythonGoal}
                          </p>
                        )}
                      </div>
                      <div className="p-3 rounded-lg bg-surface-inset border border-line">
                        <p className="text-[11px] text-ink-subtle">Agente Visualização</p>
                        <p className="mt-0.5 text-xs font-medium text-ink">
                          {activeTrace.plan.requiresVisualization
                            ? `Gráfico (${activeTrace.plan.preferredChartType || 'bar'})`
                            : 'Dispensado'}
                        </p>
                        {activeTrace.plan.vizGoal && (
                          <p className="mt-1 text-[11px] text-ink-muted line-clamp-2">
                            {activeTrace.plan.vizGoal}
                          </p>
                        )}
                      </div>
                    </div>

                    {activeTrace.plan.missingDataWarning && (
                      <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-status-warning">
                        <AlertTriangle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{activeTrace.plan.missingDataWarning}</p>
                      </div>
                    )}
                  </div>
                )}
              </Panel>

              {/* 2. Etapas e agentes acionados */}
              <Panel className="p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-ink">
                    Agentes acionados e etapas de execução
                  </h3>
                  <span className="text-xs text-ink-subtle tabular-nums">
                    {activeTrace.steps.filter((s) => s.status !== 'skipped').length} de{' '}
                    {activeTrace.steps.length} etapas executadas
                  </span>
                </div>
                <div className="space-y-2.5">
                  {activeTrace.steps.map((step, idx) => (
                    <StepCard key={step.id} step={step} index={idx} />
                  ))}
                </div>
              </Panel>

              {/* 3. Resposta auditada + indicadores + auditoria do Agente Analista */}
              <Panel className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-status-success" />
                    <h3 className="text-sm font-semibold text-ink">
                      Síntese validada pelo Agente Analista
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {activeTrace.analyst && (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          activeTrace.analyst.approved ? 'text-status-success' : 'text-status-warning'
                        }`}
                      >
                        {activeTrace.analyst.approved ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {activeTrace.analyst.approved
                          ? 'Consistência aprovada'
                          : 'Revisão com ressalvas'}
                      </span>
                    )}
                    {activeTrace.confidenceSeal && (
                      <span
                        title={activeTrace.confidenceSeal.reasons.join('\n')}
                        className={`text-[11px] px-2 py-0.5 rounded-full border cursor-help ${
                          activeTrace.confidenceSeal.level === 'verified'
                            ? 'border-status-success/40 text-status-success'
                            : activeTrace.confidenceSeal.level === 'verified_with_caveats'
                              ? 'border-status-warning/40 text-status-warning'
                              : 'border-brand-purple/40 text-brand-purple'
                        }`}
                      >
                        Selo: {activeTrace.confidenceSeal.label}
                      </span>
                    )}
                  </div>
                </div>

                {activeTrace.metrics.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {activeTrace.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="p-3.5 rounded-lg bg-surface-inset border border-line"
                      >
                        <p className="text-[11px] text-ink-muted">{m.label}</p>
                        <p className="mt-1 font-display text-lg font-semibold text-ink tabular-nums">
                          {m.value}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {renderFormattedText(activeTrace.finalAnswer)}

                {activeTrace.analyst && activeTrace.analyst.issuesFound.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-amber-500/[0.08] border border-amber-500/20 space-y-1.5">
                    <p className="text-xs font-medium text-status-warning">
                      Observações de auditoria do Agente Analista
                    </p>
                    <ul className="space-y-1 text-xs text-status-warning">
                      {activeTrace.analyst.issuesFound.map((issue, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 w-1 h-1 rounded-full bg-amber-400 shrink-0" />
                          <span>{issue}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Panel>

              {/* 4. Gráfico real (Agente Visualização) */}
              {activeTrace.chart && activeTrace.chart.data.length > 0 && (
                <Panel className="p-5">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <h3 className="text-sm font-semibold text-ink">
                      {activeTrace.chart.title}
                    </h3>
                    <span className="text-[11px] text-ink-subtle tabular-nums">
                      {activeTrace.chart.data.length} ponto(s) reais · {activeTrace.chart.chartType}
                    </span>
                  </div>
                  {activeTrace.chart.chartType === 'area' ? (
                    <AnalyticsAreaChart
                      data={activeTrace.chart.data}
                      primaryLabel={activeTrace.chart.primaryLabel}
                      height={260}
                    />
                  ) : activeTrace.chart.chartType === 'pie' ? (
                    <AnalyticsPieChart data={activeTrace.chart.data} height={260} />
                  ) : (
                    <AnalyticsBarChart
                      data={activeTrace.chart.data}
                      primaryLabel={activeTrace.chart.primaryLabel}
                      height={260}
                    />
                  )}
                </Panel>
              )}

              {/* 5. Consulta SQL real + resultado tabular */}
              {activeTrace.sqlResult && (
                <Panel className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">
                      Resultado real do Agente SQL
                    </h3>
                    <span className="text-xs text-ink-subtle tabular-nums">
                      {activeTrace.sqlResult.rowCount} linha(s) ·{' '}
                      {activeTrace.sqlResult.executionMs} ms ·{' '}
                      {activeTrace.sqlResult.attempts} tentativa(s)
                    </span>
                  </div>
                  <CodeBlock
                    title="Consulta SQLite somente leitura"
                    language="sql"
                    code={activeTrace.sqlResult.sql}
                  />
                  {activeTrace.sqlResult.error && (
                    <ErrorBanner message={activeTrace.sqlResult.error} />
                  )}
                  {activeTrace.sqlResult.columns.length > 0 &&
                    activeTrace.sqlResult.rows.length > 0 && (
                      <div className="rounded-lg border border-line overflow-x-auto bg-surface-inset">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-line text-ink-muted">
                              {activeTrace.sqlResult.columns.map((c) => (
                                <th key={c} className="px-3.5 py-2 font-medium whitespace-nowrap">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {activeTrace.sqlResult.rows.slice(0, 15).map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-fill-subtle">
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-3.5 py-2 text-ink tabular-nums whitespace-nowrap"
                                  >
                                    {cell === null
                                      ? 'NULL'
                                      : typeof cell === 'number'
                                      ? formatNumber(cell)
                                      : typeof cell === 'boolean'
                                      ? cell
                                        ? 'Sim'
                                        : 'Não'
                                      : cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                </Panel>
              )}

              {/* 6. Resultado real Python / Pandas */}
              {activeTrace.pythonResult && (
                <Panel className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">
                      Resultado real do Agente Python (
                      {TOOL_DISPLAY_NAMES[activeTrace.pythonResult.tool] ||
                        activeTrace.pythonResult.tool}
                      )
                    </h3>
                    <span className="text-xs text-ink-subtle tabular-nums">
                      {activeTrace.pythonResult.durationMs} ms
                    </span>
                  </div>
                  {activeTrace.pythonResult.error && (
                    <ErrorBanner message={activeTrace.pythonResult.error} />
                  )}
                  <CodeBlock
                    title="Saída estruturada Pandas"
                    language="json"
                    code={JSON.stringify(
                      {
                        arguments: activeTrace.pythonResult.arguments,
                        result: activeTrace.pythonResult.result,
                      },
                      null,
                      2
                    )}
                  />
                </Panel>
              )}

              {/* 7. Logs estruturados */}
              <Panel className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-ink">
                    Logs de execução ({filteredLogs.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={logAgentFilter}
                      onChange={(e) => setLogAgentFilter(e.target.value as 'all' | AgentRoleId)}
                      aria-label="Filtrar log por agente"
                      className="h-8 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue"
                    >
                      <option value="all">Todos os agentes</option>
                      {Object.entries(AGENT_META).map(([id, m]) => (
                        <option key={id} value={id}>
                          {m.shortLabel}
                        </option>
                      ))}
                    </select>
                    <select
                      value={logLevelFilter}
                      onChange={(e) =>
                        setLogLevelFilter(e.target.value as 'all' | AgentLogEntry['level'])
                      }
                      aria-label="Filtrar log por nível"
                      className="h-8 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue"
                    >
                      <option value="all">Todos os níveis</option>
                      <option value="info">INFO</option>
                      <option value="success">OK</option>
                      <option value="warn">AVISO</option>
                      <option value="error">ERRO</option>
                    </select>
                  </div>
                </div>
                <div className="max-h-[300px] overflow-y-auto divide-y divide-line bg-surface-inset font-mono text-[11.5px]">
                  {filteredLogs.length === 0 ? (
                    <p className="p-4 text-ink-subtle">Nenhum log corresponde aos filtros atuais.</p>
                  ) : (
                    filteredLogs.map((entry) => {
                      const lv = LOG_LEVEL_STYLE[entry.level];
                      const ag = AGENT_META[entry.agent];
                      return (
                        <div
                          key={entry.id}
                          className="px-4 py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3"
                        >
                          <span className="text-ink-subtle tabular-nums shrink-0">
                            {formatTimeOnly(entry.timestamp)}
                          </span>
                          <span className={`font-semibold w-12 shrink-0 ${lv.className}`}>
                            {lv.label}
                          </span>
                          <span className={`w-24 shrink-0 ${ag.color}`}>{ag.shortLabel}</span>
                          <span className="text-ink break-words">{entry.message}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      {/* Modal compacto de nova execução */}
      <Modal
        open={retryModalOpen}
        onClose={() => !retrying && setRetryModalOpen(false)}
        title="Solicitar nova execução"
        description="O Agente Orquestrador replanejará e executará novamente os agentes sobre a mesma pergunta e base real."
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRetryModalOpen(false)}
              disabled={retrying}
            >
              Cancelar
            </Button>
            <Button size="sm" onClick={handleConfirmRetry} loading={retrying}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reexecutar agora</span>
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {activeTrace && (
            <div className="p-3 rounded-lg bg-surface-inset border border-line text-xs text-ink">
              <span className="text-ink-subtle block mb-1">Pergunta original</span>
              {activeTrace.question}
            </div>
          )}
          <div>
            <label
              htmlFor="retry-guidance-input"
              className="block text-xs font-medium text-ink-muted mb-1.5"
            >
              Orientação adicional para o Orquestrador (opcional)
            </label>
            <textarea
              id="retry-guidance-input"
              rows={3}
              value={retryGuidance}
              onChange={(e) => setRetryGuidance(e.target.value)}
              placeholder="Ex.: Revise os filtros de data, use agrupamento mensal e confirme os totais via SQL..."
              className="w-full px-3 py-2.5 rounded-lg bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-none"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
