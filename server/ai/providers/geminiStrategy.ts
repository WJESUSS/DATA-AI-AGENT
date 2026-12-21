import { GoogleGenAI } from '@google/genai';
import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AITokenUsage } from '../schemas/aiResponse.ts';
import {
  AICapabilities,
  AIProviderRuntimeConfig,
  ProviderConnectionStatus,
} from '../schemas/providerConfig.ts';
import { mapHttpError, normalizeUnknownError } from '../shared/errors.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { BaseAIProviderStrategy, ProviderCompletion } from './baseStrategy.ts';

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
  const input = Number(
    usage.input_tokens ?? usage.prompt_token_count ?? usage.inputTokenCount ?? 0
  );
  const output = Number(
    usage.output_tokens ?? usage.candidates_token_count ?? usage.outputTokenCount ?? 0
  );
  const total = Number(usage.total_tokens ?? usage.total_token_count ?? input + output);
  if (!input && !output && !total) return null;
  return {
    input_tokens: input,
    output_tokens: output,
    total_tokens: total || input + output,
  };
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
    const history = params.request.messages
      .map((m) => `${m.role === 'user' ? 'Usuário' : m.role === 'assistant' ? 'Assistente' : 'Sistema'}: ${m.content}`)
      .join('\n');
    const input = [history, params.prompt].filter(Boolean).join('\n\n');

    const result = await this.transport({
      apiKey: this.runtime.apiKey,
      model: this.runtime.model,
      input,
      systemInstruction: params.systemInstruction || undefined,
      schema: params.request.jsonSchema,
    });

    if (!result.text.trim()) {
      throw new Error('Resposta vazia do Gemini.');
    }
    return {
      text: result.text,
      model: result.model || this.runtime.model,
      usage: result.usage ?? null,
    };
  }

  async checkConnection(): Promise<ProviderConnectionStatus> {
    const start = performance.now();
    try {
      const base = this.runtime.baseUrl.replace(/\/$/, '');
      const res = await this.httpTransport({
        method: 'GET',
        url: `${base}/models?key=${encodeURIComponent(this.runtime.apiKey)}`,
        timeoutMs: Math.min(this.runtime.timeoutMs, 15_000),
      });
      if (!res.ok) throw mapHttpError(this.id, res.status, res.text);
      return {
        provider: this.id,
        status: 'connected',
        checkedAt: new Date().toISOString(),
        latencyMs: Math.round(performance.now() - start),
        model: this.runtime.model,
        message: 'Conexão validada diretamente com a API do Google Gemini.',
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
