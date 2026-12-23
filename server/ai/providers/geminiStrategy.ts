import { GoogleGenAI } from '@google/genai';
import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AITokenUsage } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from './baseStrategy.ts';
import {
  assertNonEmptyText,
  FULL_CAPABILITIES,
  joinProviderUrl,
  normalizeTokenUsage,
  runConnectionProbe,
} from './shared/providerHelpers.ts';

export interface GeminiInteractionParams {
  apiKey: string;
  model: string;
  input: string;
  systemInstruction?: string;
  schema?: Record<string, unknown>;
}

export interface GeminiInteractionResult {
  text: string;
  model?: string;
  usage?: AITokenUsage | null;
}

export type GeminiTransport = (
  params: GeminiInteractionParams
) => Promise<GeminiInteractionResult>;

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getClient(apiKey: string): GoogleGenAI {
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'data-ai-agent' } },
      }),
    };
  }
  return cachedClient.client;
}

function extractUsage(raw: unknown): AITokenUsage | null {
  const record = raw as {
    usage?: Record<string, number>;
    usage_metadata?: Record<string, number>;
    usageMetadata?: Record<string, number>;
  } | null;
  const usage = record?.usage ?? record?.usage_metadata ?? record?.usageMetadata;
  if (!usage) return null;
  const normalized = normalizeTokenUsage(
    usage.input_tokens ?? usage.prompt_token_count ?? usage.inputTokenCount,
    usage.output_tokens ?? usage.candidates_token_count ?? usage.outputTokenCount,
    usage.total_tokens ?? usage.total_token_count
  );
  if (!normalized.input_tokens && !normalized.output_tokens && !normalized.total_tokens) {
    return null;
  }
  return normalized;
}

export const defaultGeminiTransport: GeminiTransport = async (params) => {
  const ai = getClient(params.apiKey);
  const interaction = await ai.interactions.create({
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    store: false,
    ...(params.schema
      ? {
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          } as never,
        }
      : {}),
  });
  const record = interaction as unknown as { output_text?: string; model?: string };
  return {
    text: record.output_text?.trim() || '',
    model: record.model,
    usage: extractUsage(interaction),
  };
};

export class GeminiStrategy extends BaseAIProviderStrategy {
  readonly id = 'gemini' as const;
  readonly label = 'Google Gemini';

  constructor(
    runtime: AIProviderRuntimeConfig,
    private readonly transport: GeminiTransport = defaultGeminiTransport,
    private readonly httpTransport: HttpTransport = fetchTransport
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
      maxContextTokens: 1_000_000,
      modalities: ['text', 'image', 'audio', 'file'],
      notes: 'Integração via SDK oficial @google/genai (interactions API).',
    };
  }

  protected async complete(params: {
    request: NormalizedAIRequest;
    systemInstruction: string;
    prompt: string;
  }): Promise<ProviderCompletion> {
    const input = this.formatPromptWithHistory(params.request, params.prompt);

    const result = await this.transport({
      apiKey: this.runtime.apiKey,
      model: this.runtime.model,
      input,
      systemInstruction: params.systemInstruction || undefined,
      schema: params.request.jsonSchema,
    });

    const text = assertNonEmptyText(this.id, result.text, 'Resposta vazia do Gemini.');
    return {
      text,
      model: result.model || this.runtime.model,
      usage: result.usage ?? null,
    };
  }

  async checkConnection(): Promise<ProviderConnectionStatus> {
    return runConnectionProbe({
      provider: this.id,
      transport: this.httpTransport,
      url: joinProviderUrl(
        this.runtime.baseUrl,
        `/models?key=${encodeURIComponent(this.runtime.apiKey)}`
      ),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: 'Conexão validada diretamente com a API do Google Gemini.',
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start),
    });
  }
}
