import React, { useCallback, useEffect, useRef, useState } from 'react';
import { renderInlineMarkdown } from '../../utils/inlineMarkdown';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Workflow,
  Wrench,
  XCircle,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  ChatStatusResponse,
  createServerChatSession,
  deleteServerChatSession,
  fetchChatSessions,
  fetchChatStatus,
} from '../../services/chatApi';
import { runMultiAgentAnalysis } from '../../services/agentsApi';
import { fetchFeedback, submitFeedback } from '../../services/correctionsApi';
import { AI_PROVIDER_LABELS, AIProviderId } from '../../types/ai';
import {
  AIProviderChoice,
  AIProviderSelector,
  readSavedProviderChoice,
} from '../ui/AIProviderSelector';
import { ChatAttachment, ChatSession, ConfidenceSeal, MessageFeedback, ToolTraceItem } from '../../types/platform';
import { formatNumber, formatRelativeTime } from '../../utils/formatters';
import { Button, CodeBlock, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsPieChart,
} from '../charts/AnalyticsCharts';

const EXAMPLE_QUESTIONS = [
  'Qual foi o produto mais vendido?',
  'Qual mês apresentou maior faturamento?',
  'Compare as vendas dos últimos seis meses.',
  'Qual vendedor teve o melhor desempenho?',
  'Identifique os principais problemas desta base.',
  'Existe alguma tendência de crescimento?',
];

const TOOL_LABELS: Record<string, string> = {
  get_dataset_metadata: 'Consulta de metadados',
  get_descriptive_statistics: 'Estatísticas descritivas',
  aggregate_data: 'Agrupamento / ranking (Pandas)',
  analyze_time_series: 'Série temporal e tendência',
  detect_data_quality_issues: 'Auditoria de qualidade',
  filter_and_preview_rows: 'Filtro de registros',
  compute_correlations: 'Correlação de Pearson',
  sqlite_readonly_engine: 'SQLite somente leitura',
  chart_spec_builder: 'Geração de gráfico',
  consistency_verifier: 'Auditoria de consistência',
};

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="text-sm font-semibold text-ink pt-1.5">
              {renderInlineMarkdown(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="text-[15px] font-semibold text-ink pt-2">
              {renderInlineMarkdown(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-brand-blue mt-1.5 w-1 h-1 rounded-full bg-brand-blue shrink-0" />
              <p className="leading-relaxed">{renderInlineMarkdown(line.slice(2))}</p>
            </div>
          );
        }
        if (/^\d+\.\s/.test(line)) {
          return (
            <p key={i} className="leading-relaxed pl-1">
              {renderInlineMarkdown(line)}
            </p>
          );
        }
        return (
          <p key={i} className="leading-relaxed">
            {renderInlineMarkdown(line)}
          </p>
        );
      })}
    </div>
  );
}

const ToolTraceBox: React.FC<{ trace: ToolTraceItem[] }> = ({ trace }) => {
  const [open, setOpen] = useState(false);
  if (!trace || trace.length === 0) return null;

  return (
    <div className="mt-3 rounded-lg border border-line bg-surface-inset overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5 text-brand-purple" />
          <span>
            {trace.length} ferramenta{trace.length > 1 ? 's' : ''} Pandas executada
            {trace.length > 1 ? 's' : ''} sobre os dados reais
          </span>
        </span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <div className="border-t border-line divide-y divide-line px-3 py-1">
          {trace.map((item, idx) => (
            <div key={idx} className="py-2 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-ink font-medium">
                {TOOL_LABELS[item.tool] || item.tool}
              </span>
              <span className={item.ok ? 'text-ink-muted' : 'text-status-warning'}>
                {item.summary}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const AttachmentRenderer: React.FC<{ att: ChatAttachment }> = ({ att }) => {
  if (att.type === 'metrics' && att.metrics) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3">
        {att.metrics.map((m) => (
          <div
            key={m.label}
            className="p-3 rounded-lg bg-surface-inset border border-line"
          >
            <p className="text-[11px] text-ink-muted">{m.label}</p>
            <p className="mt-1 font-display text-base font-semibold text-ink tabular-nums">
              {m.value}
            </p>
          </div>
        ))}
      </div>
    );
  }

  if (att.type === 'chart' && att.chartData) {
    return (
      <div className="mt-3 p-4 rounded-lg bg-surface-inset border border-line">
        {att.title && (
          <p className="text-xs font-medium text-ink mb-3">{att.title}</p>
        )}
        {att.chartType === 'area' ? (
          <AnalyticsAreaChart
            data={att.chartData}
            primaryLabel={att.seriesLabels?.primary || 'Valor'}
            secondaryLabel={att.seriesLabels?.secondary}
            height={210}
          />
        ) : att.chartType === 'pie' ? (
          <AnalyticsPieChart data={att.chartData} height={220} />
        ) : (
          <AnalyticsBarChart
            data={att.chartData}
            primaryLabel={att.seriesLabels?.primary || 'Valor'}
            height={210}
          />
        )}
      </div>
    );
  }

  if (att.type === 'table' && att.columns && att.rows) {
    return (
      <div className="mt-3 rounded-lg border border-line overflow-x-auto bg-surface-inset">
        {att.title && (
          <div className="px-3.5 py-2 border-b border-line text-xs font-medium text-ink">
            {att.title}
          </div>
        )}
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-line text-ink-muted">
              {att.columns.map((c) => (
                <th key={c} className="px-3.5 py-2 font-medium whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {att.rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-fill-subtle">
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3.5 py-2 text-ink tabular-nums whitespace-nowrap"
                  >
                    {typeof cell === 'number' ? formatNumber(cell) : cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (att.type === 'code' && att.code && att.language) {
    return (
      <div className="mt-3">
        <CodeBlock code={att.code} language={att.language} title={att.title} />
      </div>
    );
  }

  return null;
};

const ConfidenceBadge: React.FC<{ seal: ConfidenceSeal }> = ({ seal }) => (
  <span
    title={seal.reasons.join('\n')}
    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border cursor-help ${
      seal.level === 'verified'
        ? 'border-status-success/40 text-status-success'
        : seal.level === 'verified_with_caveats'
          ? 'border-status-warning/40 text-status-warning'
          : 'border-brand-purple/40 text-brand-purple'
    }`}
  >
    Selo: {seal.label}
  </span>
);

const MessageFeedbackBar: React.FC<{
  chatSessionId: string;
  messageId: string;
  datasetId?: string;
  existing?: MessageFeedback;
  onSaved: (entry: MessageFeedback) => void;
}> = ({ chatSessionId, messageId, datasetId, existing, onSaved }) => {
  const [editing, setEditing] = useState(false);
  const [correctedSql, setCorrectedSql] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (rating: 'correct' | 'incorrect', sql?: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await submitFeedback({
        chatSessionId,
        messageId,
        rating,
        note: note.trim() || undefined,
        correctedSql: sql?.trim() || undefined,
        datasetId,
      });
      onSaved(res.feedback);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao registrar feedback.');
    } finally {
      setSaving(false);
    }
  };

  if (existing && !editing) {
    return (
      <div className="mt-2.5 flex items-center gap-2 text-[11px] text-ink-subtle">
        {existing.rating === 'correct' ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
        ) : (
          <XCircle className="w-3.5 h-3.5 text-status-warning" />
        )}
        <span>
          Resposta avaliada como {existing.rating === 'correct' ? 'correta' : 'incorreta'}.
          {existing.correctionId ? ' Correção SQL enviada para revisão.' : ''}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-2">
      <div className="flex items-center gap-2 text-[11px]">
        <span className="text-ink-subtle">Esta resposta está:</span>
        <button
          type="button"
          disabled={saving}
          onClick={() => void send('correct')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-line text-ink-muted hover:text-status-success hover:border-status-success/40 cursor-pointer disabled:opacity-50"
        >
          <CheckCircle2 className="w-3 h-3" /> correta
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => setEditing((v) => !v)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-line text-ink-muted hover:text-status-warning hover:border-status-warning/40 cursor-pointer disabled:opacity-50"
        >
          <XCircle className="w-3 h-3" /> incorreta
        </button>
      </div>

      {editing && (
        <div className="rounded-lg border border-line bg-surface-inset p-2.5 space-y-2">
          <p className="text-[11px] text-ink-muted">
            Opcional: informe o SQL correto. Ele é executado em modo somente leitura e fica pendente de aprovação antes de virar exemplo do agente.
          </p>
          <textarea
            value={correctedSql}
            onChange={(e) => setCorrectedSql(e.target.value)}
            rows={3}
            placeholder="SELECT ... FROM ..."
            className="w-full px-2.5 py-2 rounded-lg bg-card border border-line text-xs font-mono text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="O que estava errado? (opcional)"
            className="w-full h-8 px-2.5 rounded-lg bg-card border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={saving} onClick={() => void send('incorrect', correctedSql)}>
              {saving ? <span className="w-3.5 h-3.5 rounded-full border-2 border-white/60 border-t-transparent animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Enviar correção</span>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {!editing && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void send('incorrect')}
          className="text-[11px] text-ink-subtle hover:text-status-warning cursor-pointer disabled:opacity-50"
        >
          Registrar apenas como incorreta
        </button>
      )}

      {error && <p className="text-[11px] text-status-warning">{error}</p>}
    </div>
  );
};

export const ChatView: React.FC = () => {
  const {
    backendDatasets,
    activeExplorerDatasetId,
    setActiveExplorerDatasetId,
    setActiveTraceId,
    setActiveRoute,
    logActivity,
    setSystemStatus,
  } = usePlatform();

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [selectedDsId, setSelectedDsId] = useState<string>(
    activeExplorerDatasetId || backendDatasets[0]?.id || ''
  );
  const [statusInfo, setStatusInfo] = useState<ChatStatusResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [input, setInput] = useState('');
  const [provider, setProvider] = useState<AIProviderChoice>(readSavedProviderChoice);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, MessageFeedback>>({});

  const endRef = useRef<HTMLDivElement>(null);

  const loadInitial = useCallback(async () => {
    setLoadingList(true);
    try {
      const [status, list] = await Promise.all([
        fetchChatStatus(),
        fetchChatSessions(),
      ]);
      setStatusInfo(status);
      setSessions(list);
      setActiveId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conectar com o assistente Gemini.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    fetchFeedback()
      .then(setFeedbackMap)
      .catch(() => {
        // feedback é opcional: falha silenciosa no carregamento inicial
      });
  }, []);

  useEffect(() => {
    if (!selectedDsId && backendDatasets.length > 0) {
      setSelectedDsId(activeExplorerDatasetId || backendDatasets[0].id);
    } else if (selectedDsId && backendDatasets.length > 0 && !backendDatasets.some((d) => d.id === selectedDsId)) {
      setSelectedDsId(backendDatasets[0].id);
    }
  }, [backendDatasets, activeExplorerDatasetId, selectedDsId]);

  const activeSession = sessions.find((s) => s.id === activeId);
  const activeDataset = backendDatasets.find((d) => d.id === selectedDsId);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, sending]);

  const handleNewConversation = async () => {
    setError(null);
    try {
      const created = await createServerChatSession(selectedDsId || undefined);
      setSessions((prev) => [created, ...prev]);
      setActiveId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao criar nova conversa.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    if (!window.confirm('Excluir esta conversa? Essa ação não pode ser desfeita.')) return;
    try {
      await deleteServerChatSession(id);
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeId === id) setActiveId(next[0]?.id ?? '');
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir conversa.');
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text) {
      setError('Digite uma pergunta antes de enviar.');
      return;
    }

    setError(null);
    setLastFailedPrompt(null);
    setSending(true);
    setSystemStatus('processing');

    try {
      const res = await runMultiAgentAnalysis({
        chatSessionId: activeId || undefined,
        datasetId: selectedDsId || undefined,
        question: text,
        syncChat: true,
        provider,
      });

      setInput('');
      if (res.session) {
        setSessions((prev) => [res.session!, ...prev.filter((s) => s.id !== res.session!.id)]);
        setActiveId(res.session.id);
      }
      setActiveTraceId(res.trace.id);

      // Atualiza cota restante da janela de rate limit
      fetchChatStatus().then(setStatusInfo).catch(() => {});

      logActivity({
        type: 'chat',
        title: 'Análise multiagente no Chat',
        description: `${activeDataset ? activeDataset.name + ' · ' : ''}${text.slice(0, 60)}`,
        route: 'chat',
      });
    } catch (err) {
      setLastFailedPrompt(text);
      setError(err instanceof Error ? err.message : 'Erro ao executar agentes.');
    } finally {
      setSending(false);
      setSystemStatus('online');
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Chat com IA"
        description="Converse em português com o Agente Orquestrador que coordena SQL, Python/Pandas, Visualização e Analista sobre seus dados reais."
        action={
          <Button variant="secondary" size="sm" onClick={handleNewConversation}>
            <MessageSquarePlus className="w-4 h-4" />
            <span>Nova conversa</span>
          </Button>
        }
      />

      {statusInfo && !statusInfo.configured && (
        <ErrorBanner message="A variável GEMINI_API_KEY não está configurada no servidor. Configure a chave em Settings > Secrets para ativar respostas reais do Gemini." />
      )}

      {backendDatasets.length === 0 && (
        <Panel className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-brand-purple/30 bg-card">
          <p className="text-xs text-ink leading-relaxed">
            Nenhuma base real carregada nesta sessão. O Gemini não usa dados fictícios — importe um arquivo CSV, XLSX ou XLS para analisar números reais.
          </p>
          <Button size="sm" onClick={() => setActiveRoute('import')}>
            <Upload className="w-3.5 h-3.5" />
            <span>Importar dados</span>
          </Button>
        </Panel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[calc(100vh-260px)]">
        {/* Lista lateral de conversas salvas no servidor */}
        <Panel className="lg:col-span-3 flex flex-col overflow-hidden max-h-[680px]">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between">
            <p className="text-xs font-semibold text-ink">Histórico</p>
            {statusInfo && (
              <span className="text-[11px] text-ink-subtle tabular-nums">
                {statusInfo.remainingInWindow}/{statusInfo.rateLimitPerMinute} min
              </span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-line">
            {loadingList ? (
              <div role="status" className="p-3.5 space-y-3" aria-busy="true" aria-label="Carregando conversas">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="space-y-1.5">
                    <div className="h-3 rounded bg-fill-hover animate-pulse" style={{ width: `${72 - i * 9}%` }} />
                    <div className="h-2.5 w-1/2 rounded bg-fill-hover animate-pulse" />
                  </div>
                ))}
              </div>
            ) : sessions.length === 0 ? (
              <div className="p-4 space-y-3">
                <p className="text-xs text-ink-subtle leading-relaxed">
                  Suas conversas desta sessão aparecerão aqui e serão mantidas entre recarregamentos.
                </p>
                <Button size="sm" variant="secondary" onClick={handleNewConversation}>
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Iniciar conversa</span>
                </Button>
              </div>
            ) : (
              sessions.map((session) => {
                const isActive = session.id === activeId;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-start justify-between gap-2 px-3.5 py-3 transition-colors ${
                      isActive ? 'bg-brand-blue/[0.08]' : 'hover:bg-fill-subtle'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(session.id);
                        if (session.datasetId && backendDatasets.some((d) => d.id === session.datasetId)) {
                          setSelectedDsId(session.datasetId);
                        }
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-ink truncate">
                        {session.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                        {session.messages.length} msg · {formatRelativeTime(session.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(session.id)}
                      aria-label={`Excluir conversa “${session.title}”`}
                      className="opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1 text-ink-subtle hover:text-status-danger transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </Panel>

        {/* Área principal da conversa */}
        <Panel className="lg:col-span-9 flex flex-col overflow-hidden h-[680px]">
          <div className="px-5 py-3 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink truncate">
                {activeSession?.title || 'Nova conversa analítica'}
              </p>
              <p className="text-[11px] text-ink-subtle">
                {statusInfo
                  ? `${statusInfo.model} · Orquestrador + SQL + Python + Visualização + Analista`
                  : 'Arquitetura multiagente'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="chat-real-dataset" className="text-[11px] text-ink-muted">
                Base ativa:
              </label>
              <select
                id="chat-real-dataset"
                value={selectedDsId}
                onChange={(e) => {
                  setSelectedDsId(e.target.value);
                  setActiveExplorerDatasetId(e.target.value);
                }}
                disabled={backendDatasets.length === 0}
                className="h-8 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue max-w-[200px] disabled:opacity-50"
              >
                {backendDatasets.length === 0 ? (
                  <option value="">Nenhuma base importada</option>
                ) : (
                  backendDatasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({formatNumber(d.profile.rowCount)} linhas)
                    </option>
                  ))
                )}
              </select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveRoute('ai_center')}
                className="hidden sm:inline-flex"
              >
                <Cpu className="w-3.5 h-3.5 text-brand-blue" />
                <span>Central de IA</span>
              </Button>
            </div>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-label="Mensagens da conversa"
            className="flex-1 overflow-y-auto px-5 py-5 space-y-5"
          >
            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto py-6">
                <div className="w-11 h-11 rounded-xl bg-brand-blue/[0.1] border border-brand-blue/25 flex items-center justify-center mb-4">
                  <Sparkles className="w-5 h-5 text-brand-blue" />
                </div>
                <h3 className="text-base font-semibold text-ink">
                  Pergunte sobre os seus dados reais
                </h3>
                <p className="mt-1.5 text-sm text-ink-muted leading-relaxed max-w-lg">
                  O Gemini consulta metadados, planeja a análise e solicita cálculos reais ao motor Python/Pandas antes de responder. Quando não houver coluna suficiente, ele informa claramente.
                </p>
                <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                  {EXAMPLE_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => handleSend(q)}
                      className="px-3.5 py-2.5 rounded-lg bg-surface-inset border border-line hover:border-brand-blue/40 text-xs text-ink hover:text-ink text-left transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[94%] sm:max-w-[85%] rounded-xl px-4 py-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-brand-purple/20 border border-brand-purple/35 text-ink'
                      : 'bg-card border border-line text-ink w-full'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-2 text-[11px]">
                    <span className="font-medium text-ink">
                      {msg.role === 'user' ? 'Você' : 'DATA AI AGENT'}
                      {msg.role === 'assistant' && (msg.provider || msg.model || statusInfo?.model) && (
                        <span className="font-mono text-brand-blue/85">
                          {' · '}
                          {msg.provider && msg.provider in AI_PROVIDER_LABELS
                            ? AI_PROVIDER_LABELS[msg.provider as AIProviderId]
                            : msg.provider || ''}
                          {msg.provider && (msg.model || statusInfo?.model) ? ' (' : ''}
                          {msg.model || statusInfo?.model || ''}
                          {msg.provider && (msg.model || statusInfo?.model) ? ')' : ''}
                        </span>
                      )}
                      {msg.datasetName && (
                        <span className="font-normal text-ink-muted"> · {msg.datasetName}</span>
                      )}
                    </span>
                    <span className="text-ink-subtle tabular-nums">
                      {msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s · ` : ''}
                      {formatRelativeTime(msg.timestamp)}
                    </span>
                  </div>

                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    renderFormattedText(msg.content)
                  )}

                  {msg.role === 'assistant' && msg.confidenceSeal && (
                    <div className="mt-2.5">
                      <ConfidenceBadge seal={msg.confidenceSeal} />
                    </div>
                  )}

                  {msg.toolTrace && msg.toolTrace.length > 0 && (
                    <ToolTraceBox trace={msg.toolTrace} />
                  )}

                  {msg.role === 'assistant' && msg.traceId && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span className="truncate">
                        {msg.agentsUsed && msg.agentsUsed.length > 0
                          ? `Agentes: ${msg.agentsUsed.map((a) => a.replace('Agente ', '')).join(' · ')}`
                          : 'Fluxo multiagente registrado'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTraceId(msg.traceId!);
                          setActiveRoute('process');
                        }}
                        className="inline-flex items-center gap-1.5 text-brand-blue hover:text-brand-blue font-medium cursor-pointer shrink-0"
                      >
                        <Workflow className="w-3.5 h-3.5" />
                        <span>Ver processo da análise</span>
                      </button>
                    </div>
                  )}

                  {msg.attachments?.map((att, idx) => (
                    <AttachmentRenderer key={idx} att={att} />
                  ))}

                  {msg.role === 'assistant' && activeSession && (
                    <MessageFeedbackBar
                      chatSessionId={activeSession.id}
                      messageId={msg.id}
                      datasetId={msg.datasetId || selectedDsId}
                      existing={feedbackMap[msg.id]}
                      onSaved={(entry) =>
                        setFeedbackMap((prev) => ({ ...prev, [entry.messageId]: entry }))
                      }
                    />
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex justify-start">
                <div role="status" className="rounded-xl px-4 py-3.5 bg-card border border-brand-blue/25 text-xs text-ink w-full max-w-md space-y-2.5 backdrop-blur-md">
                  <div className="flex items-center gap-2.5">
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-brand-blue border-t-transparent animate-spin shrink-0" aria-hidden="true" />
                    <span>IA analisando e coordenando SQL, Python e Visualização…</span>
                  </div>
                  <div className="h-1 w-full rounded-full overflow-hidden bg-fill-hover">
                    <div className="h-full w-full ai-shimmer-bar" />
                  </div>
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>

          <div className="p-4 border-t border-line bg-surface-inset backdrop-blur-xl shrink-0 space-y-2.5">
            {error && (
              <ErrorBanner
                message={error}
                onDismiss={() => setError(null)}
                onRetry={lastFailedPrompt ? () => handleSend(lastFailedPrompt) : undefined}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <AIProviderSelector
                id="chat-ai-provider"
                variant="select"
                label="Provedor"
                value={provider}
                onChange={setProvider}
                disabled={sending}
              />
              <span className="text-[11px] text-ink-subtle">
                {provider === 'auto'
                  ? 'Roteamento inteligente com fallback automático'
                  : `Acionando diretamente ${AI_PROVIDER_LABELS[provider]}`}
              </span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2.5 p-1.5 rounded-xl bg-surface-inset border border-line focus-within:border-brand-blue/55 focus-within:shadow-[0_0_24px_-10px_rgba(52,120,246,0.55)] transition-[border-color,box-shadow]"
            >
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                aria-label="Perguntar para a IA"
                name="chat-message"
                autoComplete="off"
                placeholder={
                  activeDataset
                    ? `Pergunte sobre "${activeDataset.name}"…`
                    : 'Faça uma pergunta (importe uma base para análises com números reais)…'
                }
                className="flex-1 min-h-[40px] max-h-32 px-3 py-2 bg-transparent text-sm text-ink placeholder:text-ink-subtle focus:outline-none resize-none"
              />
              <Button type="submit" loading={sending} aria-label="Enviar mensagem" className="h-[40px] px-4">
                <Send className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Enviar</span>
              </Button>
            </form>
          </div>
        </Panel>
      </div>
    </div>
  );
};
