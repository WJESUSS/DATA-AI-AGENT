import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AIProviderResponse } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderId,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';

/**
 * Contrato comum a todos os provedores de IA (Strategy Pattern).
 * A aplicação depende apenas desta interface, nunca de uma implementação concreta.
 */
export interface AIProviderStrategy {
  readonly id: AIProviderId;
  readonly label: string;

  generateResponse(request: NormalizedAIRequest): Promise<AIProviderResponse>;
  analyzeData(request: NormalizedAIRequest): Promise<AIProviderResponse>;
  generateSQL(request: NormalizedAIRequest): Promise<AIProviderResponse>;
  generatePython(request: NormalizedAIRequest): Promise<AIProviderResponse>;
  interpretResults(request: NormalizedAIRequest): Promise<AIProviderResponse>;

  checkConnection(): Promise<ProviderConnectionStatus>;
  getCapabilities(): AICapabilities;
}
