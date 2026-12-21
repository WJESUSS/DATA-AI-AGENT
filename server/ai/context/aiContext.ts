import { AIProviderStrategy } from '../interfaces/aiProviderStrategy.ts';
import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AIProviderResponse } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderId,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';

/**
 * Contexto do Strategy Pattern: delega ao provedor selecionado em tempo de
 * execução e nunca conhece detalhes internos de uma implementação concreta.
 */
export class AIContext {
  constructor(private strategy: AIProviderStrategy) {}

  setStrategy(strategy: AIProviderStrategy): void {
    this.strategy = strategy;
  }

  getStrategy(): AIProviderStrategy {
    return this.strategy;
  }

  get providerId(): AIProviderId {
    return this.strategy.id;
  }

  generateResponse(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.strategy.generateResponse(request);
  }

  analyzeData(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.strategy.analyzeData(request);
  }

  generateSQL(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.strategy.generateSQL(request);
  }

  generatePython(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.strategy.generatePython(request);
  }

  interpretResults(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.strategy.interpretResults(request);
  }

  checkConnection(): Promise<ProviderConnectionStatus> {
    return this.strategy.checkConnection();
  }

  getCapabilities(): AICapabilities {
    return this.strategy.getCapabilities();
  }
}
