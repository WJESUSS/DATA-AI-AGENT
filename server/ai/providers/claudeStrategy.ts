import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AITokenUsage, AIToolCall } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from './baseStrategy.ts';
import {
  assertJsonHttpResponse,
  assertNonEmptyText,
  FULL_CAPABILITIES,
  joinProviderUrl,
  normalizeTokenUsage,
  runConnectionProbe,
} from './shared/providerHelpers.ts';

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
      capabilities: [...FULL_CAPABILITIES],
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
    const userContent = this.formatPromptWithHistory(params.request, params.prompt);

    const res = await this.transport({
      method: 'POST',
      url: joinProviderUrl(this.runtime.baseUrl, '/v1/messages'),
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

    const parsed = assertJsonHttpResponse<AnthropicMessageResponse>(this.id, res);
    const rawText = (parsed.content ?? [])
      .filter((block): block is { type: 'text'; text?: string } => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n');

    const text = assertNonEmptyText(
      this.id,
      rawText,
      'O Claude retornou uma resposta vazia.'
    );

    const usage: AITokenUsage | null = parsed.usage
      ? normalizeTokenUsage(parsed.usage.input_tokens, parsed.usage.output_tokens)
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
    return runConnectionProbe({
      provider: this.id,
      transport: this.transport,
      url: joinProviderUrl(this.runtime.baseUrl, '/v1/models'),
      headers: this.headers(),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: 'Conexão validada diretamente com a API da Anthropic.',
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start),
    });
  }
}
