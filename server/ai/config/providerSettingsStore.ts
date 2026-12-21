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

export function defaultAISettings(): AISettings {
  const providers = {
    gemini: {
      id: 'gemini',
      label: 'Google Gemini',
      enabled: true,
      model: envValue('GEMINI_MODEL') ?? 'gemini-helium',
      apiKeyEnv: 'GEMINI_API_KEY',
      baseUrl: envValue('GEMINI_BASE_URL') ?? 'https://generativelanguage.googleapis.com/v1beta',
      priority: 8,
      maxRequestsPerDay: 500,
      monthlyBudgetUsd: 20,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    },
    claude: {
      id: 'claude',
      label: 'Claude (Anthropic)',
      enabled: true,
      model: envValue('ANTHROPIC_MODEL') ?? 'claude-sonnet-4-5',
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      baseUrl: envValue('ANTHROPIC_BASE_URL') ?? 'https://api.anthropic.com',
      priority: 7,
      maxRequestsPerDay: 500,
      monthlyBudgetUsd: 20,
      inputCostPerMillion: 3,
      outputCostPerMillion: 15,
    },
    deepseek: {
      id: 'deepseek',
      label: 'DeepSeek',
      enabled: true,
      model: envValue('DEEPSEEK_MODEL') ?? 'deepseek-chat',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      baseUrl: envValue('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com',
      priority: 6,
      maxRequestsPerDay: 500,
      monthlyBudgetUsd: 20,
      inputCostPerMillion: 0.27,
      outputCostPerMillion: 1.1,
    },
    openai: {
      id: 'openai',
      label: 'ChatGPT (OpenAI)',
      enabled: true,
      model: envValue('OPENAI_MODEL') ?? 'gpt-4o-mini',
      apiKeyEnv: 'OPENAI_API_KEY',
      baseUrl: envValue('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1',
      priority: 7,
      maxRequestsPerDay: 500,
      monthlyBudgetUsd: 20,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    },
  } satisfies Record<AIProviderId, AIProviderConfig>;

  const agentAssignments = {
    orchestrator: 'auto',
    sql_agent: 'auto',
    python_agent: 'auto',
    viz_agent: 'auto',
    analyst_agent: 'auto',
  } satisfies Record<AIAgentRole, AIProviderId | 'auto'>;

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
        persisted = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<AISettings>;
      }
    } catch {
      persisted = {};
    }

    const providers = {} as Record<AIProviderId, AIProviderConfig>;
    for (const id of AI_PROVIDER_IDS) {
      providers[id] = sanitizeProviderConfig(
        defaults.providers[id],
        persisted.providers?.[id] as Partial<AIProviderConfig> | undefined
      );
    }

    const agentAssignments = { ...defaults.agentAssignments };
    if (persisted.agentAssignments && typeof persisted.agentAssignments === 'object') {
      for (const [role, value] of Object.entries(persisted.agentAssignments)) {
        if (isAIAgentRole(role) && (value === 'auto' || isAIProviderId(value))) {
          agentAssignments[role] = value;
        }
      }
    }

    const routingRules: Partial<Record<AITaskCategory, AIProviderId[]>> = {};
    if (persisted.routingRules && typeof persisted.routingRules === 'object') {
      for (const category of AI_TASK_CATEGORIES) {
        const list = persisted.routingRules[category];
        if (Array.isArray(list)) {
          routingRules[category] = list.filter(isAIProviderId);
        }
      }
    }

    const mode =
      persisted.mode === 'manual' || persisted.mode === 'auto' || persisted.mode === 'compare'
        ? persisted.mode
        : defaults.mode;

    const sharingPolicy =
      persisted.sharingPolicy === 'blocked' ||
      persisted.sharingPolicy === 'ask' ||
      persisted.sharingPolicy === 'allowed'
        ? persisted.sharingPolicy
        : defaults.sharingPolicy;

    return {
      ...defaults,
      mode,
      defaultProvider: isAIProviderId(persisted.defaultProvider)
        ? persisted.defaultProvider
        : defaults.defaultProvider,
      providers,
      agentAssignments,
      routingRules,
      allowFallback:
        typeof persisted.allowFallback === 'boolean'
          ? persisted.allowFallback
          : defaults.allowFallback,
      sharingPolicy,
      requestTimeoutMs: Math.round(
        clampNumber(persisted.requestTimeoutMs, 5_000, 180_000, defaults.requestTimeoutMs)
      ),
      comparisonWeights: {
        content: clampNumber(persisted.comparisonWeights?.content, 0, 1, defaults.comparisonWeights.content),
        numbers: clampNumber(persisted.comparisonWeights?.numbers, 0, 1, defaults.comparisonWeights.numbers),
        structure: clampNumber(persisted.comparisonWeights?.structure, 0, 1, defaults.comparisonWeights.structure),
        length: clampNumber(persisted.comparisonWeights?.length, 0, 1, defaults.comparisonWeights.length),
        latency: clampNumber(persisted.comparisonWeights?.latency, 0, 1, defaults.comparisonWeights.latency),
      },
    };
  }

  get(): AISettings {
    return structuredClone(this.settings);
  }

  getProvider(id: AIProviderId): AIProviderConfig {
    return { ...this.settings.providers[id] };
  }

  update(patch: Partial<AISettings>): AISettings {
    const current = this.settings;
    const providers = { ...current.providers };
    if (patch.providers && typeof patch.providers === 'object') {
      for (const id of AI_PROVIDER_IDS) {
        const incoming = patch.providers[id];
        if (incoming) providers[id] = sanitizeProviderConfig(providers[id], incoming);
      }
    }

    const agentAssignments = { ...current.agentAssignments };
    if (patch.agentAssignments && typeof patch.agentAssignments === 'object') {
      for (const [role, value] of Object.entries(patch.agentAssignments)) {
        if (isAIAgentRole(role) && (value === 'auto' || isAIProviderId(value))) {
          agentAssignments[role] = value;
        }
      }
    }

    const routingRules = { ...current.routingRules };
    if (patch.routingRules && typeof patch.routingRules === 'object') {
      for (const category of AI_TASK_CATEGORIES) {
        const list = patch.routingRules[category];
        if (Array.isArray(list)) routingRules[category] = list.filter(isAIProviderId);
      }
    }

    this.settings = {
      ...current,
      mode:
        patch.mode === 'manual' || patch.mode === 'auto' || patch.mode === 'compare'
          ? patch.mode
          : current.mode,
      defaultProvider: isAIProviderId(patch.defaultProvider)
        ? patch.defaultProvider
        : current.defaultProvider,
      providers,
      agentAssignments,
      routingRules,
      allowFallback:
        typeof patch.allowFallback === 'boolean' ? patch.allowFallback : current.allowFallback,
      sharingPolicy:
        patch.sharingPolicy === 'blocked' || patch.sharingPolicy === 'ask'
          ? patch.sharingPolicy
          : patch.sharingPolicy === 'allowed'
          ? 'allowed'
          : current.sharingPolicy,
      requestTimeoutMs: Math.round(
        clampNumber(patch.requestTimeoutMs, 5_000, 180_000, current.requestTimeoutMs)
      ),
      comparisonWeights: patch.comparisonWeights
        ? {
            content: clampNumber(patch.comparisonWeights.content, 0, 1, current.comparisonWeights.content),
            numbers: clampNumber(patch.comparisonWeights.numbers, 0, 1, current.comparisonWeights.numbers),
            structure: clampNumber(patch.comparisonWeights.structure, 0, 1, current.comparisonWeights.structure),
            length: clampNumber(patch.comparisonWeights.length, 0, 1, current.comparisonWeights.length),
            latency: clampNumber(patch.comparisonWeights.latency, 0, 1, current.comparisonWeights.latency),
          }
        : current.comparisonWeights,
    };
    this.persist();
    return this.get();
  }

  updateProvider(id: AIProviderId, patch: Partial<AIProviderConfig>): AIProviderConfig {
    this.settings.providers[id] = sanitizeProviderConfig(this.settings.providers[id], patch);
    this.persist();
    return { ...this.settings.providers[id] };
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch {
      // Persistência é best-effort; a configuração continua válida em memória.
    }
  }
}
