import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AITokenUsage, AIToolCall } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';
import { AIProviderError, mapHttpError, normalizeUnknownError } from '../shared/errors.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from './baseStrategy.ts';

const ANTHROPIC_VERSION = '2023-06-01';

interface AnthropicMessageResponse {
  model?: string;
  content?: ({ type: 'text'; text?: string } | { type: 'tool_use'; id?: string; name?: string; input?: unknown })[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

export class ClaudeStrategy extends BaseAIProviderStrategy {
  readonly id = 'claude' as const;
  readonly label = 'Claude (Anthropic)';

  constructor(
    runtime: AIProviderRuntimeConfig,
    private readonly transport: HttpTransport = fetchTransport
  ) {
    super(runtime);
  }

  getCapabilities(): AICapabilities {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [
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
      ],
      supportsJsonMode: true,
      supportsToolCalling: true,
      maxContextTokens: 200_000,
      modalities: ['text', 'image', 'file'],
      notes: 'Integração via Messages API da Anthropic (JSON solicitado por instrução).',
    };
  }

  private headers(): Record<string, string> {
    return {
      'x-api-key': this.runtime.apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
    };
  }

  protected async complete(params: {
    request: NormalizedAIRequest;
    systemInstruction: string;
    prompt: string;
  }): Promise<ProviderCompletion> {
    const history = params.request.messages
      .map((m) => `${m.role === 'user' ? 'Usuário' : m.role === 'assistant' ? 'Assistente' : 'Sistema'}: ${m.content}`)
      .join('\n');
    const userContent = [history, params.prompt].filter(Boolean).join('\n\n');

    const res = await this.transport({
      method: 'POST',
      url: `${this.runtime.baseUrl.replace(/\/$/, '')}/v1/messages`,
      headers: this.headers(),
      timeoutMs: this.runtime.timeoutMs,
      body: {
        model: this.runtime.model,
        max_tokens: params.request.maxOutputTokens ?? 4096,
        system: params.systemInstruction || undefined,
        temperature: params.request.temperature,
        messages: [{ role: 'user', content: userContent }],
      },
    });

    if (!res.ok) throw mapHttpError(this.id, res.status, res.text);

    if (res.json === null) {
      throw new AIProviderError({
        provider: this.id,
        kind: 'invalid_response',
        message: `HTTP ${res.status}: ${(res.text || 'resposta vazia').slice(0, 300)}`,
      });
    }

    const parsed = res.json as AnthropicMessageResponse;
    const text = (parsed.content ?? [])
      .filter((block): block is { type: 'text'; text?: string } => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
      .trim();

    if (!text) {
      throw new AIProviderError({
        provider: this.id,
        kind: 'invalid_response',
        message: 'O Claude retornou uma resposta vazia.',
      });
    }

    const usage: AITokenUsage | null = parsed.usage
      ? {
          input_tokens: Number(parsed.usage.input_tokens ?? 0),
          output_tokens: Number(parsed.usage.output_tokens ?? 0),
          total_tokens:
            Number(parsed.usage.input_tokens ?? 0) + Number(parsed.usage.output_tokens ?? 0),
        }
      : null;

    const toolCalls: AIToolCall[] = (parsed.content ?? [])
      .filter((block): block is { type: 'tool_use'; id?: string; name?: string; input?: unknown } => block.type === 'tool_use')
      .map((block) => ({
        id: block.id,
        name: block.name ?? 'tool',
        arguments:
          block.input && typeof block.input === 'object'
            ? (block.input as Record<string, unknown>)
            : {},
      }));

    return { text, model: parsed.model || this.runtime.model, usage, toolCalls };
  }

  async checkConnection(): Promise<ProviderConnectionStatus> {
    const start = performance.now();
    try {
      const res = await this.transport({
        method: 'GET',
        url: `${this.runtime.baseUrl.replace(/\/$/, '')}/v1/models`,
        headers: this.headers(),
        timeoutMs: Math.min(this.runtime.timeoutMs, 15_000),
      });
      if (!res.ok) throw mapHttpError(this.id, res.status, res.text);
      return {
        provider: this.id,
        status: 'connected',
        checkedAt: new Date().toISOString(),
        latencyMs: Math.round(performance.now() - start),
        model: this.runtime.model,
        message: 'Conexão validada diretamente com a API da Anthropic.',
      };
    } catch (err) {
      const normalized = normalizeUnknownError(this.id, err);
      const status =
        normalized.kind === 'auth'
          ? 'auth_error'
          : normalized.kind === 'rate_limit'
          ? 'limit_reached'
          : 'unavailable';
      return {
        provider: this.id,
        status,
        checkedAt: new Date().toISOString(),
        latencyMs: Math.round(performance.now() - start),
        model: this.runtime.model,
        message: normalized.message,
      };
    }
  }
}
