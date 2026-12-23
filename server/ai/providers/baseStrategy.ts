import { AIProviderStrategy } from '../interfaces/aiProviderStrategy.ts';
import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import {
  AIProviderResponse,
  AIResponseStatus,
  AITokenUsage,
  AIToolCall,
} from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderId,
  AIProviderRuntimeConfig,
  AITaskType,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';
import { AIErrorKind, normalizeUnknownError } from '../shared/errors.ts';

export interface ProviderCompletion {
  text: string;
  model: string;
  usage?: AITokenUsage | null;
  toolCalls?: AIToolCall[];
}

const TASK_INSTRUCTIONS: Partial<Record<AITaskType, string>> = {
  generate_response:
    'Responda em português do Brasil, de forma clara, objetiva e profissional.',
  analyze_data: [
    'Você é um analista de dados sênior.',
    'Use exclusivamente os números e colunas fornecidos no contexto.',
    'NUNCA invente valores, rankings ou conclusões que não estejam nos dados.',
    'Explique limitações quando os dados não forem suficientes.',
  ].join(' '),
  generate_sql: [
    'Você é um especialista em SQL.',
    'Gere apenas UMA consulta SELECT ou WITH ... SELECT, somente leitura.',
    'Use exclusivamente tabelas e colunas do schema fornecido.',
    'Nunca gere DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE ou múltiplos statements.',
  ].join(' '),
  generate_python: [
    'Você é um cientista de dados especialista em Python, Pandas, NumPy e SciPy.',
    'Escreva código seguro para um sandbox isolado, sem rede, sem acesso a arquivos e sem imports perigosos.',
    'Use apenas nomes reais de colunas presentes nos metadados.',
  ].join(' '),
  interpret_results: [
    'Você é um analista sênior interpretando resultados estatísticos.',
    'Diferencie correlação de causalidade e só afirme o que os resultados sustentarem.',
  ].join(' '),
};

function statusFromKind(kind: AIErrorKind): AIResponseStatus {
  switch (kind) {
    case 'auth':
      return 'auth_error';
    case 'rate_limit':
      return 'rate_limited';
    case 'timeout':
      return 'timeout';
    case 'unavailable':
      return 'unavailable';
    case 'blocked':
      return 'blocked';
    default:
      return 'error';
  }
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Implementação compartilhada do contrato Strategy. Cada provedor concreto
 * implementa apenas `complete()` (transporte) e `checkConnection()`.
 */
export abstract class BaseAIProviderStrategy implements AIProviderStrategy {
  abstract readonly id: AIProviderId;
  abstract readonly label: string;

  protected constructor(protected readonly runtime: AIProviderRuntimeConfig) {}

  abstract getCapabilities(): AICapabilities;
  abstract checkConnection(): Promise<ProviderConnectionStatus>;

  protected abstract complete(params: {
    request: NormalizedAIRequest;
    systemInstruction: string;
    prompt: string;
  }): Promise<ProviderCompletion>;

  generateResponse(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.run(request, 'generate_response');
  }

  analyzeData(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.run(request, 'analyze_data');
  }

  generateSQL(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.run(request, 'generate_sql');
  }

  generatePython(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.run(request, 'generate_python');
  }

  interpretResults(request: NormalizedAIRequest): Promise<AIProviderResponse> {
    return this.run(request, 'interpret_results');
  }

  protected estimateCost(usage: AITokenUsage | null | undefined): number | null {
    if (!usage) return null;
    const inputCost = (usage.input_tokens / 1_000_000) * this.runtime.inputCostPerMillion;
    const outputCost = (usage.output_tokens / 1_000_000) * this.runtime.outputCostPerMillion;
    return round6(inputCost + outputCost);
  }

  protected formatPromptWithHistory(request: NormalizedAIRequest, prompt: string): string {
    const history = request.messages
      .map(
        (m) =>
          `${m.role === 'user' ? 'Usuário' : m.role === 'assistant' ? 'Assistente' : 'Sistema'}: ${m.content}`
      )
      .join('\n');
    return [history, prompt].filter(Boolean).join('\n\n');
  }

  protected buildConnectedStatus(start: number, message: string): ProviderConnectionStatus {
    return {
      provider: this.id,
      status: 'connected',
      checkedAt: new Date().toISOString(),
      latencyMs: Math.round(performance.now() - start),
      model: this.runtime.model,
      message,
    };
  }

  protected buildFailedConnectionStatus(
    err: ReturnType<typeof normalizeUnknownError>,
    start: number
  ): ProviderConnectionStatus {
    const status =
      err.kind === 'auth'
        ? 'auth_error'
        : err.kind === 'rate_limit'
        ? 'limit_reached'
        : 'unavailable';
    return {
      provider: this.id,
      status,
      checkedAt: new Date().toISOString(),
      latencyMs: Math.round(performance.now() - start),
      model: this.runtime.model,
      message: err.message,
    };
  }

  private buildSystemInstruction(request: NormalizedAIRequest): string {
    const parts = [
      request.systemInstruction,
      TASK_INSTRUCTIONS[request.task],
      request.jsonSchema
        ? `Responda SOMENTE com um objeto JSON válido (sem markdown) que satisfaça este JSON Schema:\n${JSON.stringify(request.jsonSchema)}`
        : '',
    ];
    return parts.filter(Boolean).join('\n\n');
  }

  private async run(
    request: NormalizedAIRequest,
    task: AITaskType
  ): Promise<AIProviderResponse> {
    const start = performance.now();
    const normalizedRequest: NormalizedAIRequest = { ...request, task };
    try {
      const completion = await this.complete({
        request: normalizedRequest,
        systemInstruction: this.buildSystemInstruction(normalizedRequest),
        prompt: request.prompt,
      });
      return {
        provider: this.id,
        model: completion.model || this.runtime.model,
        response_text: completion.text,
        status: 'success',
        execution_time: Math.round(performance.now() - start),
        token_usage: completion.usage ?? null,
        estimated_cost: this.estimateCost(completion.usage),
        tool_calls: completion.toolCalls ?? [],
        error_message: null,
        task,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      const normalized = normalizeUnknownError(this.id, err);
      return {
        provider: this.id,
        model: this.runtime.model,
        response_text: '',
        status: statusFromKind(normalized.kind),
        execution_time: Math.round(performance.now() - start),
        token_usage: null,
        estimated_cost: null,
        tool_calls: [],
        error_message: normalized.message,
        task,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
