import { NormalizedAIRequest } from '../../schemas/aiRequest.ts';
import { AITokenUsage, AIToolCall } from '../../schemas/aiResponse.ts';
import {
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../../schemas/providerConfig.ts';
import { HttpTransport } from '../../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from '../baseStrategy.ts';
import {
  assertJsonHttpResponse,
  assertNonEmptyText,
  joinProviderUrl,
  normalizeTokenUsage,
  runConnectionProbe,
} from './providerHelpers.ts';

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
    return joinProviderUrl(this.runtime.baseUrl, '/chat/completions');
  }

  private modelsUrl(): string {
    return joinProviderUrl(this.runtime.baseUrl, '/models');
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

    const parsed = assertJsonHttpResponse<OpenAIChatResponse>(this.id, res);
    const choice = parsed.choices?.[0]?.message;
    const text = assertNonEmptyText(
      this.id,
      choice?.content ?? '',
      `O provedor ${this.id} retornou uma resposta vazia.`
    );

    const usage: AITokenUsage | null = parsed.usage
      ? normalizeTokenUsage(
          parsed.usage.prompt_tokens,
          parsed.usage.completion_tokens,
          parsed.usage.total_tokens
        )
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
    return runConnectionProbe({
      provider: this.id,
      transport: this.transport,
      url: this.modelsUrl(),
      headers: this.authHeaders(),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: 'Conexão validada diretamente com a API do provedor.',
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start),
    });
  }
}
