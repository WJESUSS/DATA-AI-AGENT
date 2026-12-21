import React, { useEffect, useState } from 'react';
import { Cpu, MessageSquare, Send, ShieldCheck, Upload, Workflow } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { ChatStatusResponse, fetchChatStatus } from '../../services/chatApi';
import { runMultiAgentAnalysis } from '../../services/agentsApi';
import { formatNumber } from '../../utils/formatters';
import { Button, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';

interface ProviderCard {
  id: 'gemini' | 'claude' | 'deepseek' | 'openai';
  name: string;
  vendor: string;
  envVar: string;
  strength: string;
  accent: string;
}

const PROVIDERS: ProviderCard[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    vendor: 'Google',
    envVar: 'GEMINI_API_KEY',
    strength: 'Orquestração multiagente, leitura de metadados, SQL, Python, BI e relatórios executivos.',
    accent: 'from-brand-blue/45 to-brand-blue/20',
  },
  {
    id: 'claude',
    name: 'Claude',
    vendor: 'Anthropic',
    envVar: 'ANTHROPIC_API_KEY',
    strength: 'Raciocínio longo, revisão analítica e redação executiva detalhada.',
    accent: 'from-brand-purple/45 to-transparent',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    vendor: 'DeepSeek',
    envVar: 'DEEPSEEK_API_KEY',
    strength: 'Geração técnica de código SQL/Python e decomposição matemática.',
    accent: 'from-brand-blue/45 to-transparent',
  },
  {
    id: 'openai',
    name: 'ChatGPT',
    vendor: 'OpenAI',
    envVar: 'OPENAI_API_KEY',
    strength: 'Síntese multimodal, interpretação de negócio e comparação textual.',
    accent: 'from-emerald-400/35 to-transparent',
  },
];

export const MultiAiView: React.FC = () => {
  const { backendDatasets, setActiveRoute, setActiveTraceId, pushToast } = usePlatform();
  const [statusInfo, setStatusInfo] = useState<ChatStatusResponse | null>(null);
  const [selectedDsId, setSelectedDsId] = useState<string>(backendDatasets[0]?.id || '');
  const [question, setQuestion] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geminiResult, setGeminiResult] = useState<{
    answer: string;
    durationMs: number;
    model: string;
    traceId: string;
    agentsUsed: string[];
  } | null>(null);

  useEffect(() => {
    fetchChatStatus()
      .then((info) => setStatusInfo(info))
      .catch(() => setStatusInfo(null));
  }, []);

  useEffect(() => {
    if (!selectedDsId && backendDatasets.length > 0) {
      setSelectedDsId(backendDatasets[0].id);
    }
  }, [backendDatasets, selectedDsId]);

  const handleRunComparison = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) {
      setError('Digite uma pergunta para consultar os modelos conectados.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const { trace } = await runMultiAgentAnalysis({
        question: q,
        datasetId: selectedDsId || undefined,
        syncChat: false,
      });
      setGeminiResult({
        answer: trace.finalAnswer,
        durationMs: trace.totalDurationMs,
        model: trace.model,
        traceId: trace.id,
        agentsUsed: trace.steps
          .filter((s) => s.status === 'completed' || s.status === 'retried')
          .map((s) => s.agentName),
      });
      pushToast({
        type: 'success',
        title: 'Resposta recebida do Gemini',
        message: `Concluído em ${(trace.totalDurationMs / 1000).toFixed(1)}s`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao consultar o servidor.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Múltiplas IAs"
        description="Painel transparente para comparar provedores conectados no servidor. Apenas respostas reais são exibidas — nenhuma saída simulada é gerada."
        action={
          <Button variant="secondary" size="sm" onClick={() => setActiveRoute('chat')}>
            <MessageSquare className="w-4 h-4" />
            <span>Abrir Chat com IA</span>
          </Button>
        }
      />

      {/* Status real de cada provedor */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {PROVIDERS.map((p) => {
          const isGeminiConnected = p.id === 'gemini' && Boolean(statusInfo?.configured);
          return (
            <Panel key={p.id} interactive className="relative p-5 overflow-hidden flex flex-col">
              <div
                className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${p.accent}`}
                aria-hidden="true"
              />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-ink">{p.name}</h2>
                  <p className="text-xs text-ink-subtle">{p.vendor}</p>
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    isGeminiConnected ? 'text-brand-blue' : 'text-ink-subtle'
                  }`}
                >
                  {isGeminiConnected ? 'Conectado' : 'Aguardando chave'}
                </span>
              </div>

              <p className="mt-3 text-xs text-ink-muted leading-relaxed flex-1">
                {p.strength}
              </p>

              <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-ink-subtle truncate">{p.envVar}</span>
                {isGeminiConnected && statusInfo?.model && (
                  <span className="text-brand-blue font-mono shrink-0">{statusInfo.model}</span>
                )}
              </div>
            </Panel>
          );
        })}
      </div>

      {/* Arena de comparação real */}
      <Panel className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-brand-blue shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-ink">Arena de comparação</h2>
              <p className="text-xs text-ink-muted">
                Execute a mesma pergunta sobre sua base real e compare tempo e profundidade dos modelos conectados.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="multi-ai-dataset" className="text-xs text-ink-muted">
              Base:
            </label>
            <select
              id="multi-ai-dataset"
              value={selectedDsId}
              onChange={(e) => setSelectedDsId(e.target.value)}
              disabled={backendDatasets.length === 0}
              className="h-9 px-3 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue max-w-[240px]"
            >
              {backendDatasets.length === 0 ? (
                <option value="">Sem base importada</option>
              ) : (
                backendDatasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({formatNumber(d.profile.rowCount)} linhas)
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {backendDatasets.length === 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-surface-inset border border-line text-xs text-ink-muted">
            <span>Importe um CSV ou Excel para executar análises numéricas reais nos modelos conectados.</span>
            <Button variant="secondary" size="sm" onClick={() => setActiveRoute('import')}>
              <Upload className="w-3.5 h-3.5" />
              <span>Importar arquivo</span>
            </Button>
          </div>
        )}

        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

        <form onSubmit={handleRunComparison} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
          <textarea
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ex.: Quais os principais fatores de crescimento e riscos encontrados nos dados?"
            className="flex-1 min-h-[54px] px-3.5 py-2.5 rounded-xl bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-none"
          />
          <Button type="submit" loading={running} className="h-[54px] px-5">
            <Send className="w-4 h-4" />
            <span>Executar comparação</span>
          </Button>
        </form>

        {running && (
          <div className="space-y-2">
            <div className="h-1 w-full rounded-full overflow-hidden bg-fill-subtle">
              <div className="h-full w-full ai-shimmer-bar" />
            </div>
            <p className="text-xs text-ink-muted">Consultando provedores conectados no servidor...</p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* Coluna Gemini (real) */}
          <div className="p-4 rounded-xl bg-surface-inset border border-brand-blue/25 space-y-3 min-h-[160px] flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-line">
              <span className="text-sm font-semibold text-ink">Gemini</span>
              <span className="text-[11px] font-mono text-brand-blue tabular-nums">
                {geminiResult
                  ? `${geminiResult.model} · ${(geminiResult.durationMs / 1000).toFixed(1)}s`
                  : statusInfo?.configured
                  ? `${statusInfo.model} · pronto`
                  : 'Não configurado'}
              </span>
            </div>
            {geminiResult ? (
              <>
                <p className="text-xs sm:text-sm text-ink whitespace-pre-wrap leading-relaxed flex-1">
                  {geminiResult.answer}
                </p>
                <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-subtle">
                  <span className="truncate">
                    {geminiResult.agentsUsed.join(' · ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTraceId(geminiResult.traceId);
                      setActiveRoute('process');
                    }}
                    className="inline-flex items-center gap-1 text-brand-blue hover:text-ink cursor-pointer shrink-0"
                  >
                    <Workflow className="w-3.5 h-3.5" />
                    <span>Ver processo</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-ink-subtle leading-relaxed">
                Envie uma pergunta acima para receber a análise real do Gemini sobre os dados desta sessão.
              </p>
            )}
          </div>

          {/* Coluna Claude / DeepSeek / ChatGPT (honest server status) */}
          <div className="p-4 rounded-xl bg-surface-inset border border-line space-y-3 min-h-[160px] flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-line">
                <span className="text-sm font-semibold text-ink">Claude · DeepSeek · ChatGPT</span>
                <span className="text-[11px] text-ink-subtle">Desconectados</span>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Estes provedores externos ainda não possuem adaptadores ativos e chaves configuradas neste servidor. Para proteger sua integridade analítica, a plataforma não exibe respostas simuladas em nome de outros modelos.
              </p>
            </div>
            <div className="flex items-start gap-2 pt-3 border-t border-line text-[11px] text-ink-subtle">
              <ShieldCheck className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" />
              <span>
                Configure <span className="font-mono text-ink-muted">ANTHROPIC_API_KEY</span>, <span className="font-mono text-ink-muted">DEEPSEEK_API_KEY</span> ou <span className="font-mono text-ink-muted">OPENAI_API_KEY</span> exclusivamente no servidor (nunca no navegador).
              </span>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
};
