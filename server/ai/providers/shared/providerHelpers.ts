import { AITokenUsage } from '../../schemas/aiResponse.ts';
import {
  AICapability,
  AIProviderId,
  ProviderConnectionStatus,
} from '../../schemas/providerConfig.ts';
import { AIProviderError, mapHttpError, normalizeUnknownError } from '../../shared/errors.ts';
import { HttpResponse, HttpTransport } from '../../shared/http.ts';

export const CONNECTION_CHECK_MAX_TIMEOUT_MS = 15_000;

/**
 * Capacidades comuns aos provedores multimodais de contexto longo (Gemini e Claude).
 * Cada estratégia ainda declara suas próprias modalidades, limite de contexto e notas.
 */
export const FULL_CAPABILITIES: readonly AICapability[] = [
  'text',
  'json',
  'analysis',
  'sql',
  'python',
  'interpretation',
  'report',
  'reasoning',
  'tools',
  'vision',
  'long_context',
];

export function joinProviderUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

export function normalizeTokenUsage(
  input: unknown,
  output: unknown,
  total?: unknown
): AITokenUsage {
  const inputTokens = Number(input ?? 0);
  const outputTokens = Number(output ?? 0);
  const totalTokens = Number(total ?? inputTokens + outputTokens);
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens || inputTokens + outputTokens,
  };
}

export function assertJsonHttpResponse<T>(provider: AIProviderId, res: HttpResponse): T {
  if (!res.ok) throw mapHttpError(provider, res.status, res.text);
  if (res.json === null) {
    throw new AIProviderError({
      provider,
      kind: 'invalid_response',
      message: `HTTP ${res.status}: ${(res.text || 'resposta vazia').slice(0, 300)}`,
    });
  }
  return res.json as T;
}

export function assertNonEmptyText(provider: AIProviderId, text: string, message: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new AIProviderError({
      provider,
      kind: 'invalid_response',
      message,
    });
  }
  return trimmed;
}

export async function runConnectionProbe(params: {
  provider: AIProviderId;
  transport: HttpTransport;
  url: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  successMessage: string;
  onSuccess: (start: number, message: string) => ProviderConnectionStatus;
  onError: (
    err: ReturnType<typeof normalizeUnknownError>,
    start: number
  ) => ProviderConnectionStatus;
}): Promise<ProviderConnectionStatus> {
  const start = performance.now();
  try {
    const res = await params.transport({
      method: 'GET',
      url: params.url,
      headers: params.headers,
      timeoutMs: Math.min(params.timeoutMs, CONNECTION_CHECK_MAX_TIMEOUT_MS),
    });
    if (!res.ok) throw mapHttpError(params.provider, res.status, res.text);
    return params.onSuccess(start, params.successMessage);
  } catch (err) {
    return params.onError(normalizeUnknownError(params.provider, err), start);
  }
}
