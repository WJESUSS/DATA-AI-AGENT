import { AIProviderId } from '../schemas/providerConfig.ts';

export type AIErrorKind =
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'unavailable'
  | 'invalid_response'
  | 'blocked'
  | 'unknown';

const STATUS_BY_KIND: Record<AIErrorKind, number> = {
  auth: 403,
  rate_limit: 429,
  timeout: 504,
  unavailable: 503,
  invalid_response: 502,
  blocked: 403,
  unknown: 502,
};

export class AIProviderError extends Error {
  readonly kind: AIErrorKind;
  readonly provider?: AIProviderId;
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(params: {
    message: string;
    kind?: AIErrorKind;
    provider?: AIProviderId;
    statusCode?: number;
    retryable?: boolean;
    cause?: unknown;
  }) {
    super(params.message, params.cause ? { cause: params.cause } : undefined);
    this.name = 'AIProviderError';
    this.kind = params.kind ?? 'unknown';
    this.provider = params.provider;
    this.statusCode = params.statusCode ?? STATUS_BY_KIND[this.kind];
    this.retryable = params.retryable ?? ['rate_limit', 'timeout', 'unavailable'].includes(this.kind);
  }
}

export function mapHttpError(provider: AIProviderId, status: number, body: string): AIProviderError {
  const detail = body.trim().slice(0, 240);
  if (status === 401 || status === 403) {
    return new AIProviderError({
      provider,
      kind: 'auth',
      message: `Falha de autenticação na API de ${provider}. Verifique a chave configurada no servidor. ${detail}`.trim(),
    });
  }
  if (status === 429) {
    return new AIProviderError({
      provider,
      kind: 'rate_limit',
      message: `Limite de requisições atingido em ${provider}. Aguarde e tente novamente. ${detail}`.trim(),
    });
  }
  if (status === 408 || status === 504) {
    return new AIProviderError({
      provider,
      kind: 'timeout',
      message: `Tempo esgotado ao comunicar com ${provider}.`,
    });
  }
  if (status >= 500) {
    return new AIProviderError({
      provider,
      kind: 'unavailable',
      message: `${provider} está indisponível no momento (HTTP ${status}). ${detail}`.trim(),
    });
  }
  return new AIProviderError({
    provider,
    kind: 'unknown',
    message: `Erro da API de ${provider} (HTTP ${status}). ${detail}`.trim(),
  });
}

export function normalizeUnknownError(provider: AIProviderId | undefined, err: unknown): AIProviderError {
  if (err instanceof AIProviderError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (/abort|timeout|timed out|ETIMEDOUT/i.test(raw)) {
    return new AIProviderError({
      provider,
      kind: 'timeout',
      message: `Tempo esgotado ao comunicar com o provedor de IA.`,
      cause: err,
    });
  }
  if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(raw)) {
    return new AIProviderError({
      provider,
      kind: 'unavailable',
      message: `Não foi possível conectar ao provedor de IA: ${raw.slice(0, 200)}`,
      cause: err,
    });
  }
  return new AIProviderError({
    provider,
    kind: 'unknown',
    message: raw.slice(0, 300) || 'Erro desconhecido ao chamar o provedor de IA.',
    cause: err,
  });
}
