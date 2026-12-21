import { AIProviderResponse, AIResponseStatus } from '../schemas/aiResponse.ts';
import { AIProviderId } from '../schemas/providerConfig.ts';

const FALLBACK_ELIGIBLE: ReadonlySet<AIResponseStatus> = new Set([
  'unavailable',
  'timeout',
  'rate_limited',
  'auth_error',
  'error',
]);

export interface FallbackRunResult extends AIProviderResponse {
  fallback_from?: AIProviderId;
  attempts: {
    provider: AIProviderId;
    status: AIResponseStatus;
    execution_time: number;
    error_message: string | null;
  }[];
}

/**
 * Executa a cadeia de provedores registrando TODAS as tentativas.
 * O fallback nunca é silencioso: a resposta final carrega `fallback_from`
 * e o histórico de tentativas para exibição na interface.
 */
export class FallbackManager {
  async run(params: {
    primary: AIProviderId;
    candidates: AIProviderId[];
    allowFallback: boolean;
    mode: 'manual' | 'auto';
    run: (provider: AIProviderId) => Promise<AIProviderResponse>;
  }): Promise<FallbackRunResult> {
    const order = [params.primary, ...params.candidates.filter((id) => id !== params.primary)];
    const attempts: FallbackRunResult['attempts'] = [];
    let last: AIProviderResponse | null = null;

    for (const provider of order) {
      const response = await params.run(provider);
      last = response;
      attempts.push({
        provider,
        status: response.status,
        execution_time: response.execution_time,
        error_message: response.error_message,
      });

      if (response.status === 'success') {
        return {
          ...response,
          fallback_from: provider !== params.primary ? params.primary : undefined,
          attempts,
        };
      }

      const canContinue =
        params.allowFallback &&
        params.mode === 'auto' &&
        FALLBACK_ELIGIBLE.has(response.status);
      if (!canContinue) {
        return { ...response, attempts };
      }
    }

    return { ...(last as AIProviderResponse), attempts };
  }
}
