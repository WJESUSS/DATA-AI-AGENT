import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Play,
  PlugZap,
  RefreshCw,
  Scale,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { Button, ErrorBanner, Panel, SectionHeader, SkeletonLine } from '../ui/Primitives';
import { compareAI, executeAI, fetchAIProviders, testAIProvider } from '../../services/aiApi';
import {
  AIComparisonResult,
  AIExecutionResult,
  AIProviderId,
  AIProviderPublicConfig,
  AIResponseStatus,
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  ProviderConnectionState,
} from '../../types/ai';

const STATUS_META: Record<
  ProviderConnectionState,
  { label: string; chip: string; dot: string }
> = {
  connected: {
    label: 'Conectado',
    chip: 'text-brand-blue bg-brand-blue/10 border-brand-blue/30',
    dot: 'bg-brand-blue',
  },
  not_configured: {
    label: 'Não configurado',
    chip: 'text-ink-muted bg-fill-subtle border-line',
    dot: 'bg-ink-subtle',
  },
  unavailable: {
    label: 'Indisponível',
    chip: 'text-status-danger bg-rose-500/10 border-rose-500/25',
    dot: 'bg-rose-400',
  },
  limit_reached: {
    label: 'Limite atingido',
    chip: 'text-status-warning bg-amber-500/10 border-amber-500/25',
    dot: 'bg-amber-400',
  },
  auth_error: {
    label: 'Erro de autenticação',
    chip: 'text-status-danger bg-rose-500/10 border-rose-500/25',
    dot: 'bg-rose-400',
  },
  unknown: {
    label: 'Não verificado',
    chip: 'text-ink-muted bg-fill-subtle border-line',
    dot: 'bg-ink-subtle',
  },
};

function formatCost(value: number | null): string {
  if (value === null || value === undefined) return '—';
  return `US$ ${value.toFixed(4)}`;
}

const RESPONSE_STATUS_META: Record<AIResponseStatus, { label: string; className: string }> = {
  success: { label: 'Sucesso', className: 'text-brand-blue bg-brand-blue/10 border-brand-blue/30' },
  error: { label: 'Erro', className: 'text-status-danger bg-rose-500/10 border-rose-500/25' },
  timeout: { label: 'Timeout', className: 'text-status-warning bg-amber-500/10 border-amber-500/25' },
  auth_error: { label: 'Erro de autenticação', className: 'text-status-danger bg-rose-500/10 border-rose-500/25' },
  rate_limited: { label: 'Limite atingido', className: 'text-status-warning bg-amber-500/10 border-amber-500/25' },
  unavailable: { label: 'Indisponível', className: 'text-status-danger bg-rose-500/10 border-rose-500/25' },
  blocked: { label: 'Bloqueado', className: 'text-ink-muted bg-fill-subtle border-line' },
};

export const AICenterView: React.FC = () => {
  const { pushToast, setActiveRoute } = usePlatform();
  const [providers, setProviders] = useState<AIProviderPublicConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState<AIProviderId | null>(null);

  const [prompt, setPrompt] = useState('');
  const [selected, setSelected] = useState<AIProviderId[]>([]);
  const [sharingConsent, setSharingConsent] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<AIComparisonResult | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  const [runPrompt, setRunPrompt] = useState('');
  const [runProvider, setRunProvider] = useState<'auto' | AIProviderId>('gemini');
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<AIExecutionResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAIProviders();
      setProviders(list);
      setSelected((prev) => {
        if (prev.length > 0) return prev;
        const configured = list.filter((p) => p.configured).map((p) => p.id);
        return configured.length > 0 ? configured.slice(0, 2) : [];
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar provedores de IA.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async (id: AIProviderId) => {
    setTesting(id);
    try {
      const connection = await testAIProvider(id);
      setProviders((prev) =>
        prev.map((provider) => (provider.id === id ? { ...provider, connection } : provider))
      );
      if (connection.status === 'connected') {
        pushToast({
          type: 'success',
          title: `${AI_PROVIDER_LABELS[id]} conectado`,
          message: connection.message,
        });
      } else {
        pushToast({
          type: 'error',
          title: `Falha ao testar ${AI_PROVIDER_LABELS[id]}`,
          message: connection.message || connection.status,
        });
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Falha ao testar conexão',
        message: err instanceof Error ? err.message : 'Erro desconhecido.',
      });
    } finally {
      setTesting(null);
    }
  };

  const toggleProvider = (id: AIProviderId) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const handleRun = async () => {
    if (!runPrompt.trim()) {
      setRunError('Escreva uma pergunta para executar.');
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const result = await executeAI({
        prompt: runPrompt.trim(),
        mode: runProvider === 'auto' ? 'auto' : 'manual',
        provider: runProvider === 'auto' ? undefined : runProvider,
        allowExternalSharing: sharingConsent,
      });
      setRunResult(result);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Falha ao executar a IA.');
    } finally {
      setRunning(false);
    }
  };

  const handleCompare = async () => {
    if (!prompt.trim()) {
      setComparisonError('Escreva uma pergunta para comparar.');
      return;
    }
    if (selected.length < 2) {
      setComparisonError('Selecione pelo menos dois provedores.');
      return;
    }
    setComparing(true);
    setComparisonError(null);
    try {
      const result = await compareAI({
        prompt: prompt.trim(),
        providers: selected,
        allowExternalSharing: sharingConsent,
      });
      setComparison(result);
    } catch (err) {
      setComparisonError(err instanceof Error ? err.message : 'Falha ao comparar provedores.');
    } finally {
      setComparing(false);
    }
  };

  const configuredCount = useMemo(
    () => providers.filter((provider) => provider.configured).length,
    [providers]
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Central de Inteligência Artificial"
        icon={<BrainCircuit className="w-6 h-6" />}
        accent="violet"
        description="Status real de cada provedor, consumo, custos e comparação lado a lado entre Gemini, Claude, DeepSeek e ChatGPT."
        action={
          <Button size="sm" variant="secondary" onClick={() => void load()} loading={loading}>
            <RefreshCw className="w-4 h-4" />
            <span>Atualizar</span>
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {loading
          ? AI_PROVIDER_IDS.map((id) => (
              <Panel key={id} className="p-5 space-y-3">
                <SkeletonLine className="h-4 w-24" />
                <SkeletonLine className="h-8 w-32" />
                <SkeletonLine className="h-3 w-full" />
              </Panel>
            ))
          : providers.map((provider) => {
              const meta = STATUS_META[provider.connection.status];
              const tokens =
                provider.usage.totalInputTokens + provider.usage.totalOutputTokens;
              return (
                <Panel key={provider.id} className="p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">
                        {provider.label}
                      </p>
                      <p className="text-[11px] font-mono text-ink-subtle truncate">
                        {provider.model}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap ${meta.chip}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <p className="text-ink-subtle">Latência</p>
                      <p className="text-ink tabular-nums">
                        {provider.connection.latencyMs ?? provider.usage.lastLatencyMs ?? '—'}
                        {(provider.connection.latencyMs ?? provider.usage.lastLatencyMs) != null ? ' ms' : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-subtle">Chamadas</p>
                      <p className="text-ink tabular-nums">{provider.usage.calls}</p>
                    </div>
                    <div>
                      <p className="text-ink-subtle">Tokens</p>
                      <p className="text-ink tabular-nums">{tokens.toLocaleString('pt-BR')}</p>
                    </div>
                    <div>
                      <p className="text-ink-subtle">Custo estimado</p>
                      <p className="text-ink tabular-nums">
                        {formatCost(provider.usage.estimatedCostUsd)}
                      </p>
                    </div>
                  </div>

                  {provider.connection.message && (
                    <p className="text-[11px] text-ink-subtle leading-relaxed line-clamp-2">
                      {provider.connection.message}
                    </p>
                  )}

                  <div className="flex items-center gap-2 mt-auto pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => void handleTest(provider.id)}
                      loading={testing === provider.id}
                    >
                      <PlugZap className="w-3.5 h-3.5" />
                      <span>Testar</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="flex-1"
                      onClick={() => setActiveRoute('ai_config')}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Configurar</span>
                    </Button>
                  </div>
                </Panel>
              );
            })}
      </div>

      <Panel className="p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-ink flex items-center gap-2">
            <Play className="w-4 h-4 text-brand-purple" />
            Executar com provedor escolhido
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Escolha um provedor específico ou deixe o roteador inteligente decidir com base em
            capacidades, custo, latência e disponibilidade.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-3">
          <div>
            <label htmlFor="ai-run-provider" className="block text-[11px] text-ink-muted mb-1">Provedor</label>
            <select
              id="ai-run-provider"
              value={runProvider}
              onChange={(e) => setRunProvider(e.target.value as 'auto' | AIProviderId)}
              className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue"
            >
              <option value="auto">Automático (roteador)</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id} disabled={!provider.configured}>
                  {provider.label}
                  {provider.configured ? '' : ' (não configurado)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ai-run-prompt" className="block text-[11px] text-ink-muted mb-1">Pergunta</label>
            <textarea
              id="ai-run-prompt"
              value={runPrompt}
              onChange={(e) => setRunPrompt(e.target.value)}
              rows={2}
              placeholder="Ex.: Explique a diferença entre média e mediana em um conjunto de vendas."
              className="w-full px-3 py-2 rounded-lg bg-surface-inset border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-y"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[11px] text-ink-muted cursor-pointer">
            <input
              type="checkbox"
              checked={sharingConsent}
              onChange={(e) => setSharingConsent(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#3478F6] cursor-pointer"
            />
            Autorizo enviar esta pergunta ao provedor externo
          </label>
          <Button size="sm" onClick={() => void handleRun()} loading={running}>
            <Play className="w-4 h-4" />
            <span>Executar</span>
          </Button>
        </div>

        {runError && <ErrorBanner message={runError} />}

        {runResult && (
          <div aria-live="polite" className="space-y-3 pt-2 border-t border-line">
            {runResult.routing && (
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Roteador escolheu{' '}
                <span className="text-ink font-medium">
                  {AI_PROVIDER_LABELS[runResult.routing.provider]}
                </span>{' '}
                (score {runResult.routing.score}).{' '}
                {runResult.routing.reasons.slice(0, 3).join(' · ')}
              </p>
            )}
            {runResult.responses.map((response, index) => {
              const meta = RESPONSE_STATUS_META[response.status];
              return (
                <div
                  key={`${response.provider}-${index}`}
                  className="rounded-lg border border-line bg-surface-inset p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      {AI_PROVIDER_LABELS[response.provider]}
                      <span className="ml-2 font-mono text-[10px] text-ink-subtle">
                        {response.model}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.className}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted tabular-nums">
                    <span>{response.execution_time} ms</span>
                    <span>
                      {response.token_usage
                        ? `${response.token_usage.total_tokens} tokens`
                        : 'tokens n/d'}
                    </span>
                    <span>{formatCost(response.estimated_cost)}</span>
                    {response.fallback_from && (
                      <span className="text-status-warning">
                        fallback de {AI_PROVIDER_LABELS[response.fallback_from]}
                      </span>
                    )}
                  </div>
                  {response.attempts && response.attempts.length > 1 && (
                    <p className="text-[10px] text-ink-subtle">
                      Tentativas:{' '}
                      {response.attempts
                        .map((attempt) => `${attempt.provider} (${attempt.status})`)
                        .join(' → ')}
                    </p>
                  )}
                  {response.status === 'success' ? (
                    <div className="text-xs text-ink whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                      {response.response_text}
                    </div>
                  ) : (
                    <p className="text-xs text-status-danger flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {response.error_message || response.status}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <Scale className="w-4 h-4 text-brand-blue" />
              Comparador de IA
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Envie a mesma pergunta para dois ou mais provedores e compare respostas,
              números e custos. Nenhuma resposta é tratada como correta por padrão.
            </p>
          </div>
          <span className="text-[11px] text-ink-subtle whitespace-nowrap">
            {configuredCount} provedor(es) configurado(s)
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {providers.map((provider) => {
            const active = selected.includes(provider.id);
            return (
              <button
                key={provider.id}
                type="button"
                onClick={() => toggleProvider(provider.id)}
                aria-pressed={active}
                disabled={!provider.configured && !active}
                title={!provider.configured ? `${provider.apiKeyEnv} não configurada` : undefined}
                className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-brand-blue/10 text-ink border-brand-blue/40'
                    : 'bg-card text-ink-muted border-line hover:border-line'
                }`}
              >
                {active ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-brand-blue" />
                ) : (
                  <BrainCircuit className="w-3.5 h-3.5" />
                )}
                {provider.label}
              </button>
            );
          })}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          aria-label="Pergunta para comparar entre provedores"
          placeholder="Ex.: Analise o faturamento da empresa e identifique as principais tendências."
          rows={4}
          className="w-full px-3 py-2.5 rounded-lg bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[11px] text-ink-muted cursor-pointer">
            <input
              type="checkbox"
              checked={sharingConsent}
              onChange={(e) => setSharingConsent(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#3478F6] cursor-pointer"
            />
            Autorizo enviar esta pergunta aos provedores externos selecionados
          </label>
          <Button size="sm" onClick={() => void handleCompare()} loading={comparing}>
            <Sparkles className="w-4 h-4" />
            <span>Comparar respostas</span>
          </Button>
        </div>

        {comparisonError && <ErrorBanner message={comparisonError} />}

        {comparison && (
          <div aria-live="polite" className="space-y-4 pt-2 border-t border-line">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {comparison.entries.map((entry) => (
                <div
                  key={entry.provider}
                  className="rounded-lg border border-line bg-surface-inset p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      {AI_PROVIDER_LABELS[entry.provider]}
                    </span>
                    <span className="text-[10px] font-mono text-ink-subtle">
                      {entry.response.model}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted tabular-nums">
                    <span>{entry.response.execution_time} ms</span>
                    <span>
                      {entry.response.token_usage
                        ? `${entry.response.token_usage.total_tokens} tokens`
                        : 'tokens n/d'}
                    </span>
                    <span>{formatCost(entry.response.estimated_cost)}</span>
                    <span className="text-brand-blue">Qualidade {entry.qualityScore}/100</span>
                  </div>
                  {entry.response.status === 'success' ? (
                    <div className="text-xs text-ink whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                      {entry.response.response_text}
                    </div>
                  ) : (
                    <p className="text-xs text-status-danger flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {entry.response.error_message || entry.response.status}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-lg border border-line p-3.5 space-y-2">
                <p className="text-xs font-semibold text-ink">Divergências numéricas</p>
                {comparison.numericDivergences.length === 0 ? (
                  <p className="text-[11px] text-ink-subtle">
                    Nenhuma métrica numérica rotulada foi identificada nas respostas.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {comparison.numericDivergences.slice(0, 10).map((item) => (
                      <li key={item.metric} className="text-[11px] leading-relaxed">
                        <span className={item.divergent ? 'text-status-warning' : 'text-ink-muted'}>
                          {item.metric}
                        </span>
                        <span className="text-ink-subtle">
                          {' '}
                          ·{' '}
                          {Object.entries(item.values)
                            .map(([provider, value]) => `${provider}: ${value}`)
                            .join(' | ')}{' '}
                          · variação {item.spreadPercent}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-lg border border-line p-3.5 space-y-2">
                <p className="text-xs font-semibold text-ink">Observações conceituais</p>
                <ul className="space-y-1.5">
                  {comparison.conceptualNotes.map((note) => (
                    <li key={note} className="text-[11px] text-ink-muted leading-relaxed">
                      • {note}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};
