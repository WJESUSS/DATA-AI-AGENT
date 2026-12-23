import fs from 'node:fs';
import path from 'node:path';
import {
  AI_AGENT_ROLES,
  AI_PROVIDER_IDS,
  AI_TASK_CATEGORIES,
  AIAgentRole,
  AIProviderConfig,
  AIProviderId,
  AISettings,
  AITaskCategory,
  isAIAgentRole,
  isAIProviderId,
} from '../schemas/providerConfig.ts';

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

const DEFAULT_PROVIDER_LIMITS = {
  enabled: true,
  maxRequestsPerDay: 500,
  monthlyBudgetUsd: 20,
} as const;

const ALLOWED_MODES = ['manual', 'auto', 'compare'] as const;
const ALLOWED_SHARING_POLICIES = ['blocked', 'ask', 'allowed'] as const;
const COMPARISON_WEIGHT_KEYS = ['content', 'numbers', 'structure', 'length', 'latency'] as const;

function buildDefaultProviderConfig(params: {
  id: AIProviderId;
  label: string;
  modelEnv: string;
  defaultModel: string;
  apiKeyEnv: string;
  baseUrlEnv: string;
  defaultBaseUrl: string;
  priority: number;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
}): AIProviderConfig {
  return {
    id: params.id,
    label: params.label,
    ...DEFAULT_PROVIDER_LIMITS,
    model: envValue(params.modelEnv) ?? params.defaultModel,
    apiKeyEnv: params.apiKeyEnv,
    baseUrl: envValue(params.baseUrlEnv) ?? params.defaultBaseUrl,
    priority: params.priority,
    inputCostPerMillion: params.inputCostPerMillion,
    outputCostPerMillion: params.outputCostPerMillion,
  };
}

export function defaultAISettings(): AISettings {
  const providers = {
    gemini: buildDefaultProviderConfig({
      id: 'gemini',
      label: 'Google Gemini',
      modelEnv: 'GEMINI_MODEL',
      defaultModel: 'gemini-helium',
      apiKeyEnv: 'GEMINI_API_KEY',
      baseUrlEnv: 'GEMINI_BASE_URL',
      defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      priority: 8,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    }),
    claude: buildDefaultProviderConfig({
      id: 'claude',
      label: 'Claude (Anthropic)',
      modelEnv: 'ANTHROPIC_MODEL',
      defaultModel: 'claude-sonnet-4-5',
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      baseUrlEnv: 'ANTHROPIC_BASE_URL',
      defaultBaseUrl: 'https://api.anthropic.com',
      priority: 7,
      inputCostPerMillion: 3,
      outputCostPerMillion: 15,
    }),
    deepseek: buildDefaultProviderConfig({
      id: 'deepseek',
      label: 'DeepSeek',
      modelEnv: 'DEEPSEEK_MODEL',
      defaultModel: 'deepseek-chat',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      baseUrlEnv: 'DEEPSEEK_BASE_URL',
      defaultBaseUrl: 'https://api.deepseek.com',
      priority: 6,
      inputCostPerMillion: 0.27,
      outputCostPerMillion: 1.1,
    }),
    openai: buildDefaultProviderConfig({
      id: 'openai',
      label: 'ChatGPT (OpenAI)',
      modelEnv: 'OPENAI_MODEL',
      defaultModel: 'gpt-4o-mini',
      apiKeyEnv: 'OPENAI_API_KEY',
      baseUrlEnv: 'OPENAI_BASE_URL',
      defaultBaseUrl: 'https://api.openai.com/v1',
      priority: 7,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    }),
  } satisfies Record<AIProviderId, AIProviderConfig>;

  const agentAssignments = Object.fromEntries(
    AI_AGENT_ROLES.map((role) => [role, 'auto'])
  ) as Record<AIAgentRole, AIProviderId | 'auto'>;

  return {
    mode: 'auto',
    defaultProvider: 'gemini',
    providers,
    agentAssignments,
    routingRules: {},
    allowFallback: true,
    sharingPolicy: 'ask',
    requestTimeoutMs: 60_000,
    comparisonWeights: { content: 0.3, numbers: 0.2, structure: 0.2, length: 0.15, latency: 0.15 },
  };
}

export function defaultSettingsFilePath(): string {
  return path.resolve(process.cwd(), 'data', 'ai', 'providers.json');
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeProviderConfig(
  base: AIProviderConfig,
  patch: Partial<AIProviderConfig> | undefined
): AIProviderConfig {
  if (!patch) return { ...base };
  return {
    ...base,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : base.enabled,
    model:
      typeof patch.model === 'string' && patch.model.trim()
        ? patch.model.trim().slice(0, 120)
        : base.model,
    priority: clampNumber(patch.priority, 0, 100, base.priority),
    maxRequestsPerDay: Math.round(
      clampNumber(patch.maxRequestsPerDay, 0, 100_000, base.maxRequestsPerDay)
    ),
    monthlyBudgetUsd: clampNumber(patch.monthlyBudgetUsd, 0, 100_000, base.monthlyBudgetUsd),
    inputCostPerMillion: clampNumber(
      patch.inputCostPerMillion,
      0,
      10_000,
      base.inputCostPerMillion
    ),
    outputCostPerMillion: clampNumber(
      patch.outputCostPerMillion,
      0,
      10_000,
      base.outputCostPerMillion
    ),
  };
}

function pickAllowed<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function mergeAgentAssignments(
  base: AISettings['agentAssignments'],
  incoming: unknown
): AISettings['agentAssignments'] {
  const result = { ...base };
  if (incoming && typeof incoming === 'object') {
    for (const [role, value] of Object.entries(incoming)) {
      if (isAIAgentRole(role) && (value === 'auto' || isAIProviderId(value))) {
        result[role] = value;
      }
    }
  }
  return result;
}

function mergeRoutingRules(
  base: AISettings['routingRules'],
  incoming: unknown
): AISettings['routingRules'] {
  const result: Partial<Record<AITaskCategory, AIProviderId[]>> = { ...base };
  if (incoming && typeof incoming === 'object') {
    const record = incoming as Partial<Record<AITaskCategory, unknown>>;
    for (const category of AI_TASK_CATEGORIES) {
      const list = record[category];
      if (Array.isArray(list)) {
        result[category] = list.filter(isAIProviderId);
      }
    }
  }
  return result;
}

function mergeComparisonWeights(
  base: AISettings['comparisonWeights'],
  incoming: Partial<AISettings['comparisonWeights']> | undefined
): AISettings['comparisonWeights'] {
  if (!incoming || typeof incoming !== 'object') return { ...base };
  const result = { ...base };
  for (const key of COMPARISON_WEIGHT_KEYS) {
    result[key] = clampNumber(incoming[key], 0, 1, base[key]);
  }
  return result;
}

function mergeSettings(base: AISettings, patch: Partial<AISettings>): AISettings {
  const providers = {} as Record<AIProviderId, AIProviderConfig>;
  const incomingProviders =
    patch.providers && typeof patch.providers === 'object' ? patch.providers : undefined;
  for (const id of AI_PROVIDER_IDS) {
    providers[id] = sanitizeProviderConfig(
      base.providers[id],
      incomingProviders?.[id] as Partial<AIProviderConfig> | undefined
    );
  }

  return {
    ...base,
    mode: pickAllowed(patch.mode, ALLOWED_MODES, base.mode),
    defaultProvider: isAIProviderId(patch.defaultProvider)
      ? patch.defaultProvider
      : base.defaultProvider,
    providers,
    agentAssignments: mergeAgentAssignments(base.agentAssignments, patch.agentAssignments),
    routingRules: mergeRoutingRules(base.routingRules, patch.routingRules),
    allowFallback:
      typeof patch.allowFallback === 'boolean' ? patch.allowFallback : base.allowFallback,
    sharingPolicy: pickAllowed(patch.sharingPolicy, ALLOWED_SHARING_POLICIES, base.sharingPolicy),
    requestTimeoutMs: Math.round(
      clampNumber(patch.requestTimeoutMs, 5_000, 180_000, base.requestTimeoutMs)
    ),
    comparisonWeights: mergeComparisonWeights(base.comparisonWeights, patch.comparisonWeights),
  };
}

/**
 * Persistência server-side apenas de configurações NÃO sensíveis.
 * Chaves de API vivem exclusivamente em variáveis de ambiente.
 */
export class ProviderSettingsStore {
  private settings: AISettings;

  constructor(private readonly filePath: string = defaultSettingsFilePath()) {
    this.settings = this.load();
  }

  private load(): AISettings {
    const defaults = defaultAISettings();
    let persisted: Partial<AISettings> = {};
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          persisted = parsed as Partial<AISettings>;
        }
      }
    } catch {
      persisted = {};
    }
    return mergeSettings(defaults, persisted);
  }

  get(): AISettings {
    return structuredClone(this.settings);
  }

  getProvider(id: AIProviderId): AIProviderConfig {
    return { ...this.settings.providers[id] };
  }

  update(patch: Partial<AISettings>): AISettings {
    this.settings = mergeSettings(this.settings, patch);
    this.persist();
    return this.get();
  }

  updateProvider(id: AIProviderId, patch: Partial<AIProviderConfig>): AIProviderConfig {
    this.settings.providers[id] = sanitizeProviderConfig(this.settings.providers[id], patch);
    this.persist();
    return { ...this.settings.providers[id] };
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    const tempPath = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(tempPath, JSON.stringify(this.settings, null, 2), 'utf-8');
      fs.renameSync(tempPath, this.filePath);
    } catch {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Falha ao limpar temporário não deve interromper o fluxo.
      }
      // Persistência é best-effort; a configuração continua válida em memória.
    }
  }
}
