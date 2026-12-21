import { AIProviderStrategy } from '../interfaces/aiProviderStrategy.ts';
import {
  AICapabilities,
  AI_PROVIDER_IDS,
  AIProviderId,
  AIProviderRuntimeConfig,
} from '../schemas/providerConfig.ts';
import { AIProviderError } from '../shared/errors.ts';
import { ProviderRegistry } from '../registry/providerRegistry.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';

export class AIProviderFactory {
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly settingsStore: ProviderSettingsStore,
    private readonly usageTracker: UsageTracker
  ) {}

  hasApiKey(id: AIProviderId): boolean {
    const config = this.settingsStore.getProvider(id);
    return Boolean(process.env[config.apiKeyEnv]?.trim());
  }

  isEnabled(id: AIProviderId): boolean {
    return this.settingsStore.getProvider(id).enabled;
  }

  isConfigured(id: AIProviderId): boolean {
    return this.isEnabled(id) && this.hasApiKey(id);
  }

  getRuntimeConfig(id: AIProviderId): AIProviderRuntimeConfig {
    const config = this.settingsStore.getProvider(id);
    const apiKey = process.env[config.apiKeyEnv]?.trim() ?? '';
    return {
      id,
      model: config.model,
      apiKey,
      baseUrl: config.baseUrl,
      timeoutMs: this.settingsStore.get().requestTimeoutMs,
      inputCostPerMillion: config.inputCostPerMillion,
      outputCostPerMillion: config.outputCostPerMillion,
    };
  }

  create(id: AIProviderId): AIProviderStrategy {
    const config = this.settingsStore.getProvider(id);
    if (!config.enabled) {
      throw new AIProviderError({
        provider: id,
        kind: 'blocked',
        statusCode: 503,
        message: `O provedor ${config.label} está desativado nas configurações de IA.`,
      });
    }
    if (!this.hasApiKey(id)) {
      throw new AIProviderError({
        provider: id,
        kind: 'unavailable',
        statusCode: 503,
        message: `O provedor ${config.label} não está configurado. Defina ${config.apiKeyEnv} no ambiente do servidor.`,
      });
    }
    const limit = this.usageTracker.checkLimits(config);
    if (!limit.allowed) {
      throw new AIProviderError({
        provider: id,
        kind: 'rate_limit',
        message: limit.reason ?? 'Limite de uso atingido.',
      });
    }
    return this.registry.create(id, this.getRuntimeConfig(id));
  }

  /** Cria a estratégia apenas para consultar capacidades, sem exigir credencial. */
  describe(id: AIProviderId): AICapabilities {
    return this.registry.create(id, this.getRuntimeConfig(id)).getCapabilities();
  }

  availableIds(): AIProviderId[] {
    return AI_PROVIDER_IDS.filter((id) => this.isConfigured(id));
  }
}
