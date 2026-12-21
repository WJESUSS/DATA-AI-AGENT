import { AIProviderStrategy } from '../interfaces/aiProviderStrategy.ts';
import { AIProviderId, AIProviderRuntimeConfig } from '../schemas/providerConfig.ts';
import { AIProviderError } from '../shared/errors.ts';
import { ClaudeStrategy } from '../providers/claudeStrategy.ts';
import { DeepSeekStrategy } from '../providers/deepseekStrategy.ts';
import { GeminiStrategy } from '../providers/geminiStrategy.ts';
import { OpenAIStrategy } from '../providers/openaiStrategy.ts';

export type StrategyCreator = (runtime: AIProviderRuntimeConfig) => AIProviderStrategy;

/**
 * Registry de provedores: permite registrar novas estratégias sem alterar
 * o restante da aplicação (Open/Closed Principle).
 */
export class ProviderRegistry {
  private readonly creators = new Map<AIProviderId, StrategyCreator>();

  register(id: AIProviderId, creator: StrategyCreator): this {
    this.creators.set(id, creator);
    return this;
  }

  has(id: AIProviderId): boolean {
    return this.creators.has(id);
  }

  list(): AIProviderId[] {
    return [...this.creators.keys()];
  }

  create(id: AIProviderId, runtime: AIProviderRuntimeConfig): AIProviderStrategy {
    const creator = this.creators.get(id);
    if (!creator) {
      throw new AIProviderError({
        provider: id,
        kind: 'unavailable',
        message: `Provedor de IA não registrado: ${id}.`,
      });
    }
    return creator(runtime);
  }
}

export function createDefaultProviderRegistry(): ProviderRegistry {
  return new ProviderRegistry()
    .register('gemini', (runtime) => new GeminiStrategy(runtime))
    .register('claude', (runtime) => new ClaudeStrategy(runtime))
    .register('deepseek', (runtime) => new DeepSeekStrategy(runtime))
    .register('openai', (runtime) => new OpenAIStrategy(runtime));
}
