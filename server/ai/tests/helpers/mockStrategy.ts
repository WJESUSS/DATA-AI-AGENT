import { AIProviderStrategy } from '../../interfaces/aiProviderStrategy.ts';
import { AIProviderResponse, AIResponseStatus } from '../../schemas/aiResponse.ts';
import {
  AICapability,
  AIProviderId,
  ProviderConnectionStatus,
} from '../../schemas/providerConfig.ts';

export interface MockStrategyOptions {
  capabilities?: AICapability[];
  text?: string;
  status?: AIResponseStatus;
  connectionStatus?: ProviderConnectionStatus['status'];
  latencyMs?: number;
}

/**
 * Estratégia fake usada EXCLUSIVAMENTE em testes automatizados.
 * Nunca é registrada na aplicação real.
 */
export function makeMockStrategy(
  id: AIProviderId,
  options: MockStrategyOptions = {}
): AIProviderStrategy {
  const capabilities: AICapability[] = options.capabilities ?? ['text', 'json'];

  const respond = async (task: string): Promise<AIProviderResponse> => {
    const status = options.status ?? 'success';
    return {
      provider: id,
      model: `${id}-mock-model`,
      response_text: status === 'success' ? options.text ?? `Resposta simulada de ${id}` : '',
      status,
      execution_time: options.latencyMs ?? 10,
      token_usage:
        status === 'success' ? { input_tokens: 10, output_tokens: 20, total_tokens: 30 } : null,
      estimated_cost: status === 'success' ? 0.001 : null,
      tool_calls: [],
      error_message: status === 'success' ? null : `Falha simulada de ${id}`,
      task: task as AIProviderResponse['task'],
      timestamp: new Date().toISOString(),
    };
  };

  return {
    id,
    label: `${id} mock`,
    generateResponse: () => respond('generate_response'),
    analyzeData: () => respond('analyze_data'),
    generateSQL: () => respond('generate_sql'),
    generatePython: () => respond('generate_python'),
    interpretResults: () => respond('interpret_results'),
    checkConnection: async () => ({
      provider: id,
      status: options.connectionStatus ?? 'connected',
      checkedAt: new Date().toISOString(),
      latencyMs: options.latencyMs ?? 10,
      model: `${id}-mock-model`,
      message: 'Mock de teste',
    }),
    getCapabilities: () => ({
      provider: id,
      models: [`${id}-mock-model`],
      capabilities,
      supportsJsonMode: true,
      supportsToolCalling: capabilities.includes('tools'),
      maxContextTokens: 32_000,
      modalities: ['text'],
      notes: 'Estratégia de teste',
    }),
  };
}
