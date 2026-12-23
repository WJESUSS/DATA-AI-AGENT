import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { fetchAIProviders } from '../../services/aiApi';
import {
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  AIProviderId,
  AIProviderPublicConfig,
} from '../../types/ai';

export type AIProviderChoice = AIProviderId | 'auto';

const STORAGE_KEY = 'data_ai_agent_selected_provider';
const CACHE_TTL_MS = 30_000;

let cachedProviders: AIProviderPublicConfig[] | null = null;
let cachedAt = 0;
let inflightPromise: Promise<AIProviderPublicConfig[]> | null = null;

async function loadProvidersCached(): Promise<AIProviderPublicConfig[]> {
  const now = Date.now();
  if (cachedProviders && now - cachedAt < CACHE_TTL_MS) {
    return cachedProviders;
  }
  if (!inflightPromise) {
    inflightPromise = fetchAIProviders()
      .then((list) => {
        cachedProviders = list;
        cachedAt = Date.now();
        return list;
      })
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function readSavedProviderChoice(): AIProviderChoice {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'auto' || (raw && (AI_PROVIDER_IDS as string[]).includes(raw))) {
      return raw as AIProviderChoice;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

export function saveProviderChoice(choice: AIProviderChoice): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // ignore
  }
}

export function useAIProviderOptions() {
  const [providers, setProviders] = useState<AIProviderPublicConfig[]>(cachedProviders ?? []);
  const [loading, setLoading] = useState(!cachedProviders);

  useEffect(() => {
    let active = true;
    loadProvidersCached()
      .then((list) => {
        if (active) setProviders(list);
      })
      .catch(() => {
        // Mantém lista vazia com fallback honesto
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { providers, loading };
}

interface AIProviderSelectorProps {
  value: AIProviderChoice;
  onChange: (next: AIProviderChoice) => void;
  variant?: 'grid' | 'select';
  label?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export const AIProviderSelector: React.FC<AIProviderSelectorProps> = ({
  value,
  onChange,
  variant = 'grid',
  label = 'Provedor de IA',
  id = 'ai-provider-selector',
  disabled = false,
  className = '',
}) => {
  const { providers, loading } = useAIProviderOptions();

  const statusById = new Map<AIProviderId, AIProviderPublicConfig>();
  for (const p of providers) statusById.set(p.id, p);

  const isAvailable = (providerId: AIProviderId): boolean => {
    const info = statusById.get(providerId);
    if (!info) return false;
    return info.configured && info.enabled;
  };

  // Se o provedor salvo anteriormente não estiver mais configurado, volta automaticamente para 'auto'
  useEffect(() => {
    if (loading || value === 'auto' || providers.length === 0) return;
    if (!isAvailable(value)) {
      onChange('auto');
      saveProviderChoice('auto');
    }
  }, [loading, onChange, providers.length, value]);

  const handleSelect = (next: AIProviderChoice) => {
    onChange(next);
    saveProviderChoice(next);
  };

  if (variant === 'select') {
    return (
      <div className={`inline-flex items-center gap-1.5 ${className}`}>
        <label htmlFor={id} className="text-[11px] text-ink-muted whitespace-nowrap">
          {label}:
        </label>
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(e) => handleSelect(e.target.value as AIProviderChoice)}
          className="h-8 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue disabled:opacity-50"
        >
          <option value="auto">Automático</option>
          {AI_PROVIDER_IDS.map((pid) => {
            const info = statusById.get(pid);
            const ok = isAvailable(pid);
            const suffix = loading ? '' : ok ? '' : info && !info.enabled ? ' (desativado)' : ' (sem chave)';
            return (
              <option key={pid} value={pid} disabled={!loading && !ok}>
                {AI_PROVIDER_LABELS[pid]}
                {suffix}
              </option>
            );
          })}
        </select>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-xs font-medium text-ink-muted flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-brand-blue" />
          <span>{label}</span>
        </span>
        {!loading && providers.length > 0 && (
          <span className="text-[11px] text-ink-subtle tabular-nums">
            {providers.filter((p) => p.configured && p.enabled).length} de {AI_PROVIDER_IDS.length} ativo
            {providers.filter((p) => p.configured && p.enabled).length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label={label}
        className="grid grid-cols-2 sm:grid-cols-5 gap-1.5"
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={value === 'auto'}
          onClick={() => handleSelect('auto')}
          title="Roteamento inteligente com fallback entre os provedores configurados"
          className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 ${
            value === 'auto'
              ? 'bg-brand-blue/[0.12] border-brand-blue/50 text-ink'
              : 'bg-surface-inset border-line text-ink-muted hover:text-ink hover:border-line-strong'
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-brand-purple shrink-0" />
          <span className="truncate">Automático</span>
        </button>

        {AI_PROVIDER_IDS.map((pid) => {
          const info = statusById.get(pid);
          const ok = loading ? true : isAvailable(pid);
          const selected = value === pid;
          const tooltip = !info
            ? `Status de ${AI_PROVIDER_LABELS[pid]} indisponível`
            : ok
            ? `Acionar ${AI_PROVIDER_LABELS[pid]} (${info.model})`
            : !info.configured
            ? `Configure ${info.apiKeyEnv} no servidor para ativar ${AI_PROVIDER_LABELS[pid]}`
            : `${AI_PROVIDER_LABELS[pid]} está desativado na Configuração de IA`;

          return (
            <button
              key={pid}
              type="button"
              disabled={disabled || (!loading && !ok)}
              aria-pressed={selected}
              onClick={() => handleSelect(pid)}
              title={tooltip}
              className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors flex items-center justify-center gap-1.5 ${
                selected
                  ? 'bg-brand-blue/[0.12] border-brand-blue/50 text-ink cursor-pointer'
                  : ok
                  ? 'bg-surface-inset border-line text-ink-muted hover:text-ink hover:border-line-strong cursor-pointer'
                  : 'bg-surface-inset/60 border-line/70 text-ink-subtle opacity-60 cursor-not-allowed'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  ok ? 'bg-emerald-400' : 'bg-amber-400/70'
                }`}
              />
              <span className="truncate">{AI_PROVIDER_LABELS[pid]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
