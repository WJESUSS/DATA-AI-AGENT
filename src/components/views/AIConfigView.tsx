import React, { useEffect, useState } from 'react';
import { KeyRound, Save, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
import {
  Button,
  ErrorBanner,
  Panel,
  SectionHeader,
  SkeletonLine,
} from '../ui/Primitives';
import {
  fetchAIConfig,
  fetchAIProviders,
  updateAIConfig,
  updateAIProvider,
} from '../../services/aiApi';
import {
  AI_AGENT_LABELS,
  AI_AGENT_ROLES,
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  AI_TASK_CATEGORIES,
  AI_TASK_LABELS,
  AIAgentRole,
  AIProviderConfig,
  AIProviderId,
  AIProviderPublicConfig,
  AISettings,
} from '../../types/ai';

const inputClass =
  'w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue';
const labelClass = 'block text-[11px] text-ink-muted mb-1';

export const AIConfigView: React.FC = () => {
  const { pushToast } = usePlatform();
  const { user, authLoading, signInWithGoogle } = useAuth();
  const [config, setConfig] = useState<AISettings | null>(null);
  const [providers, setProviders] = useState<AIProviderPublicConfig[]>([]);
  const [drafts, setDrafts] = useState<Record<AIProviderId, AIProviderConfig> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, list] = await Promise.all([fetchAIConfig(), fetchAIProviders()]);
      setConfig(cfg);
      setProviders(list);
      setDrafts(structuredClone(cfg.providers));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar configurações de IA.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateDraft = (id: AIProviderId, patch: Partial<AIProviderConfig>) => {
    setDrafts((prev) => (prev ? { ...prev, [id]: { ...prev[id], ...patch } } : prev));
  };

  const handleSave = async () => {
    if (!config || !drafts) return;
    setSaving(true);
    setError(null);
    try {
      await updateAIConfig({
        mode: config.mode,
        defaultProvider: config.defaultProvider,
        agentAssignments: config.agentAssignments,
        routingRules: config.routingRules,
        allowFallback: config.allowFallback,
        sharingPolicy: config.sharingPolicy,
        requestTimeoutMs: config.requestTimeoutMs,
        comparisonWeights: config.comparisonWeights,
      });
      for (const id of AI_PROVIDER_IDS) {
        const draft = drafts[id];
        await updateAIProvider(id, {
          enabled: draft.enabled,
          model: draft.model,
          priority: draft.priority,
          maxRequestsPerDay: draft.maxRequestsPerDay,
          monthlyBudgetUsd: draft.monthlyBudgetUsd,
          inputCostPerMillion: draft.inputCostPerMillion,
          outputCostPerMillion: draft.outputCostPerMillion,
        });
      }
      pushToast({
        type: 'success',
        title: 'Configuração de IA salva',
        message: 'Preferências e limites atualizados no servidor.',
      });
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao salvar configuração de IA.';
      setError(message);
      pushToast({ type: 'error', title: 'Falha ao salvar', message });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !config) {
    return (
      <div className="space-y-6">
        <SectionHeader
          title="Configuração de Inteligência Artificial"
          icon={<SlidersHorizontal className="w-6 h-6" />}
          accent="blue"
        />
        <Panel className="p-5 space-y-3">
          <SkeletonLine className="h-5 w-40" />
          <SkeletonLine className="h-9 w-full" />
          <SkeletonLine className="h-9 w-2/3" />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Configuração de Inteligência Artificial"
        icon={<SlidersHorizontal className="w-6 h-6" />}
        accent="blue"
        description="Provedores, modelos, limites, orçamento, privacidade e atribuição de cada agente. Chaves de API ficam apenas em variáveis de ambiente no servidor."
        action={
          <Button size="sm" onClick={() => void handleSave()} loading={saving} disabled={!config}>
            <Save className="w-4 h-4" />
            <span>Salvar alterações</span>
          </Button>
        }
      />

      {!user && (
        <Panel className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-brand-blue/30">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-ink">
              Autenticação de administrador necessária para salvar
            </p>
            <p className="text-[11px] text-ink-muted">
              Você pode consultar as configurações atuais, mas alterações globais de provedores exigem login com uma conta Google autorizada.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={authLoading}
            onClick={() => void signInWithGoogle()}
          >
            Entrar com Google
          </Button>
        </Panel>
      )}

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <Panel className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-brand-blue" />
          <h2 className="text-base font-semibold text-ink">Segurança das credenciais</h2>
        </div>
        <p className="text-xs text-ink-muted leading-relaxed">
          Nenhuma chave é aceita ou armazenada pela interface, localStorage ou banco de dados.
          Configure cada chave como variável de ambiente no servidor:
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {providers.map((provider) => (
            <div
              key={provider.id}
              className="rounded-lg border border-line bg-surface-inset px-3 py-2"
            >
              <p className="text-[11px] font-medium text-ink">{provider.label}</p>
              <p className="text-[10px] font-mono text-brand-blue truncate">
                {provider.apiKeyEnv}
              </p>
              <p
                className={`text-[10px] mt-0.5 ${
                  provider.hasApiKey ? 'text-brand-blue' : 'text-ink-subtle'
                }`}
              >
                {provider.hasApiKey ? 'Chave presente no ambiente' : 'Chave ausente'}
              </p>
            </div>
          ))}
        </div>
      </Panel>

      {config && drafts && (
        <>
          <Panel className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-brand-purple" />
              <h2 className="text-base font-semibold text-ink">Provedores de IA</h2>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {AI_PROVIDER_IDS.map((id) => {
                const draft = drafts[id];
                const live = providers.find((provider) => provider.id === id);
                return (
                  <div
                    key={id}
                    className="rounded-lg border border-line bg-surface-inset p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-ink">{AI_PROVIDER_LABELS[id]}</p>
                        <p className="text-[10px] font-mono text-ink-subtle">
                          {live?.apiKeyEnv} · {live?.connection.status ?? 'unknown'}
                        </p>
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] text-ink-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.enabled}
                          onChange={(e) => updateDraft(id, { enabled: e.target.checked })}
                          className="w-3.5 h-3.5 accent-[#3478F6] cursor-pointer"
                        />
                        Ativo
                      </label>
                    </div>

                    <div>
                      <label htmlFor={`ai-model-${id}`} className={labelClass}>Modelo</label>
                      <input
                        id={`ai-model-${id}`}
                        value={draft.model}
                        onChange={(e) => updateDraft(id, { model: e.target.value })}
                        className={inputClass}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label htmlFor={`ai-priority-${id}`} className={labelClass}>Prioridade</label>
                        <input
                          id={`ai-priority-${id}`}
                          type="number"
                          min={0}
                          max={100}
                          value={draft.priority}
                          onChange={(e) => updateDraft(id, { priority: Number(e.target.value) })}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor={`ai-limit-${id}`} className={labelClass}>Limite/dia</label>
                        <input
                          id={`ai-limit-${id}`}
                          type="number"
                          min={0}
                          value={draft.maxRequestsPerDay}
                          onChange={(e) =>
                            updateDraft(id, { maxRequestsPerDay: Number(e.target.value) })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor={`ai-budget-${id}`} className={labelClass}>Orçamento/mês (US$)</label>
                        <input
                          id={`ai-budget-${id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={draft.monthlyBudgetUsd}
                          onChange={(e) =>
                            updateDraft(id, { monthlyBudgetUsd: Number(e.target.value) })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor={`ai-input-cost-${id}`} className={labelClass}>Custo entrada /1M</label>
                        <input
                          id={`ai-input-cost-${id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={draft.inputCostPerMillion}
                          onChange={(e) =>
                            updateDraft(id, { inputCostPerMillion: Number(e.target.value) })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor={`ai-output-cost-${id}`} className={labelClass}>Custo saída /1M</label>
                        <input
                          id={`ai-output-cost-${id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={draft.outputCostPerMillion}
                          onChange={(e) =>
                            updateDraft(id, { outputCostPerMillion: Number(e.target.value) })
                          }
                          className={inputClass}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="p-5 space-y-4">
              <h2 className="text-base font-semibold text-ink">Seleção, fallback e privacidade</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ai-mode" className={labelClass}>Modo padrão</label>
                  <select
                    id="ai-mode"
                    value={config.mode === 'compare' ? 'auto' : config.mode}
                    onChange={(e) =>
                      setConfig({ ...config, mode: e.target.value as AISettings['mode'] })
                    }
                    className={inputClass}
                  >
                    <option value="auto">Automático (roteador decide)</option>
                    <option value="manual">Manual (provedor escolhido)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-default-provider" className={labelClass}>Provedor padrão (modo manual)</label>
                  <select
                    id="ai-default-provider"
                    value={config.defaultProvider}
                    onChange={(e) =>
                      setConfig({ ...config, defaultProvider: e.target.value as AIProviderId })
                    }
                    className={inputClass}
                  >
                    {AI_PROVIDER_IDS.map((id) => (
                      <option key={id} value={id}>
                        {AI_PROVIDER_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-sharing-policy" className={labelClass}>Política de privacidade</label>
                  <select
                    id="ai-sharing-policy"
                    value={config.sharingPolicy}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        sharingPolicy: e.target.value as AISettings['sharingPolicy'],
                      })
                    }
                    className={inputClass}
                  >
                    <option value="allowed">Permitir envio aos provedores</option>
                    <option value="ask">Exigir autorização explícita</option>
                    <option value="blocked">Bloquear envio externo</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-timeout" className={labelClass}>Timeout por requisição (ms)</label>
                  <input
                    id="ai-timeout"
                    type="number"
                    min={5000}
                    max={180000}
                    step={1000}
                    value={config.requestTimeoutMs}
                    onChange={(e) =>
                      setConfig({ ...config, requestTimeoutMs: Number(e.target.value) })
                    }
                    className={inputClass}
                  />
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-xs text-ink">
                  Permitir fallback automático quando o provedor falhar
                </span>
                <input
                  type="checkbox"
                  checked={config.allowFallback}
                  onChange={(e) => setConfig({ ...config, allowFallback: e.target.checked })}
                  className="w-4 h-4 accent-[#3478F6] cursor-pointer"
                />
              </label>
              <p className="text-[11px] text-ink-subtle leading-relaxed flex items-start gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                O fallback só ocorre no modo automático e sempre retorna qual provedor respondeu
                e quais tentativas falharam. No modo manual e na comparação não há troca silenciosa.
              </p>
            </Panel>

            <Panel className="p-5 space-y-4">
              <h2 className="text-base font-semibold text-ink">Atribuição por agente</h2>
              <p className="text-[11px] text-ink-subtle">
                Cada agente pode usar um provedor fixo ou deixar o roteador decidir.
              </p>
              <div className="space-y-2.5">
                {AI_AGENT_ROLES.map((role) => (
                  <div key={role} className="flex items-center justify-between gap-3">
                    <span className="text-xs text-ink">{AI_AGENT_LABELS[role]}</span>
                    <select
                      aria-label={`Provedor do ${AI_AGENT_LABELS[role]}`}
                      value={config.agentAssignments[role] ?? 'auto'}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          agentAssignments: {
                            ...config.agentAssignments,
                            [role]: e.target.value as AIAgentRole | AIProviderId,
                          } as AISettings['agentAssignments'],
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue min-w-[150px]"
                    >
                      <option value="auto">Automático</option>
                      {AI_PROVIDER_IDS.map((id) => (
                        <option key={id} value={id}>
                          {AI_PROVIDER_LABELS[id]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="p-5 space-y-3">
              <h2 className="text-base font-semibold text-ink">Preferência de roteamento por tarefa</h2>
              <p className="text-[11px] text-ink-subtle">
                É apenas uma preferência de score; o roteador continua considerando capacidades,
                latência, custo e disponibilidade.
              </p>
              <div className="space-y-2">
                {AI_TASK_CATEGORIES.map((category) => (
                  <div key={category} className="flex items-center justify-between gap-3">
                    <span className="text-xs text-ink">{AI_TASK_LABELS[category]}</span>
                    <select
                      aria-label={`Preferência de roteamento para ${AI_TASK_LABELS[category]}`}
                      value={config.routingRules[category]?.[0] ?? 'none'}
                      onChange={(e) => {
                        const value = e.target.value;
                        const nextRules = { ...config.routingRules };
                        if (value === 'none') delete nextRules[category];
                        else nextRules[category] = [value as AIProviderId];
                        setConfig({ ...config, routingRules: nextRules });
                      }}
                      className="h-8 px-2 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue min-w-[150px]"
                    >
                      <option value="none">Sem preferência</option>
                      {AI_PROVIDER_IDS.map((id) => (
                        <option key={id} value={id}>
                          {AI_PROVIDER_LABELS[id]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel className="p-5 space-y-3">
              <h2 className="text-base font-semibold text-ink">
                Critérios de qualidade da comparação
              </h2>
              <p className="text-[11px] text-ink-subtle">
                Pesos de 0 a 1 usados para pontuar as respostas no comparador. Não indicam qual
                provedor é superior.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['content', 'Conteúdo'],
                    ['numbers', 'Números'],
                    ['structure', 'Estrutura'],
                    ['length', 'Extensão'],
                    ['latency', 'Latência'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label htmlFor={`ai-weight-${key}`} className={labelClass}>{label}</label>
                    <input
                      id={`ai-weight-${key}`}
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.comparisonWeights[key]}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          comparisonWeights: {
                            ...config.comparisonWeights,
                            [key]: Number(e.target.value),
                          },
                        })
                      }
                      className={inputClass}
                    />
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-ink-subtle pt-1">
                Categorias disponíveis: {AI_TASK_CATEGORIES.length} · Agentes:{' '}
                {AI_AGENT_ROLES.length}
              </p>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};
