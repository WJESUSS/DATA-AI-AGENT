import { NormalizedAIRequest } from '../../schemas/aiRequest.ts';
import { AITokenUsage, AIToolCall } from '../../schemas/aiResponse.ts';
import {
  AIProviderId,
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../../schemas/providerConfig.ts';
import { AIProviderError, mapHttpError, normalizeUnknownError } from '../../shared/errors.ts';
import { HttpTransport } from '../../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from '../baseStrategy.ts';

interface OpenAIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface OpenAIChatResponse {
  model?: string;
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
    };
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/**
 * Base compartilhada para APIs compatíveis com o formato Chat Completions
 * (OpenAI e DeepSeek). Cada provedor concreto fica em seu próprio arquivo.
 */
export abstract class OpenAICompatibleStrategy extends BaseAIProviderStrategy {
  protected constructor(
    runtime: AIProviderRuntimeConfig,
    protected readonly transport: HttpTransport
  ) {
    super(runtime);
  }

  private chatUrl(): string {
    return `${this.runtime.baseUrl.replace(/\/$/, '')}/chat/completions`;
  }

  private modelsUrl(): string {
    return `${this.runtime.baseUrl.replace(/\/$/, '')}/models`;
  }

  private authHeaders(): Record<string, string> {
    return { Authorization: `Bearer ${this.runtime.apiKey}` };
  }

  protected async complete(params: {
    request: NormalizedAIRequest;
    systemInstruction: string;
    prompt: string;
  }): Promise<ProviderCompletion> {
    const messages: OpenAIChatMessage[] = [];
    if (params.systemInstruction) {
      messages.push({ role: 'system', content: params.systemInstruction });
    }
    for (const msg of params.request.messages) {
      messages.push({ role: msg.role, content: msg.content });
    }
    messages.push({ role: 'user', content: params.prompt });

    const res = await this.transport({
      method: 'POST',
      url: this.chatUrl(),
      headers: this.authHeaders(),
      timeoutMs: this.runtime.timeoutMs,
      body: {
        model: this.runtime.model,
        messages,
        temperature: params.request.temperature,
        max_tokens: params.request.maxOutputTokens,
        response_format: params.request.jsonSchema ? { type: 'json_object' } : undefined,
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

    const parsed = res.json as OpenAIChatResponse;
    const choice = parsed.choices?.[0]?.message;
    const text = (choice?.content ?? '').trim();
    if (!text) {
      throw new AIProviderError({
        provider: this.id,
        kind: 'invalid_response',
        message: `O provedor ${this.id} retornou uma resposta vazia.`,
      });
    }

    const usage: AITokenUsage | null = parsed.usage
      ? {
          input_tokens: Number(parsed.usage.prompt_tokens ?? 0),
          output_tokens: Number(parsed.usage.completion_tokens ?? 0),
          total_tokens: Number(
            parsed.usage.total_tokens ??
              Number(parsed.usage.prompt_tokens ?? 0) + Number(parsed.usage.completion_tokens ?? 0)
          ),
        }
      : null;

    const toolCalls: AIToolCall[] = (choice?.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name ?? 'tool',
      arguments: this.parseArguments(call.function?.arguments),
    }));

    return { text, model: parsed.model || this.runtime.model, usage, toolCalls };
  }

  private parseArguments(raw?: string): Record<string, unknown> {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return { raw };
    }
  }

  async checkConnection(): Promise<ProviderConnectionStatus> {
    const start = performance.now();
    try {
      const res = await this.transport({
        method: 'GET',
        url: this.modelsUrl(),
        headers: this.authHeaders(),
        timeoutMs: Math.min(this.runtime.timeoutMs, 15_000),
      });
      if (!res.ok) throw mapHttpError(this.id, res.status, res.text);
      return {
        provider: this.id,
        status: 'connected',
        checkedAt: new Date().toISOString(),
        latencyMs: Math.round(performance.now() - start),
        model: this.runtime.model,
        message: 'Conexão validada diretamente com a API do provedor.',
      };
    } catch (err) {
      const normalized = normalizeUnknownError(this.id, err);
      return this.connectionStatusFromError(normalized, start);
    }
  }

  protected connectionStatusFromError(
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
      provider: this.id as AIProviderId,
      status,
      checkedAt: new Date().toISOString(),
      latencyMs: Math.round(performance.now() - start),
      model: this.runtime.model,
      message: err.message,
    };
  }
}
