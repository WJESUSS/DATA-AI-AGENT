import { AIContext } from '../context/aiContext.ts';
import { AIProviderFactory } from '../factory/aiProviderFactory.ts';
import { FallbackManager } from '../fallback/fallbackManager.ts';
import { IntelligentRouter, RoutingDecision } from '../router/intelligentRouter.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';
import { createDefaultProviderRegistry } from '../registry/providerRegistry.ts';
import {
  AIAgentRole,
  AI_PROVIDER_IDS,
  AICapabilities,
  AIExecutionMode,
  AIProviderId,
  AIProviderPublicConfig,
  AIProviderUsageStats,
  AISettings,
  AITaskCategory,
  AITaskType,
  ProviderConnectionStatus,
  isAIProviderId,
} from '../schemas/providerConfig.ts';
import {
  AICompareRequest,
  AIRequest,
  JsonSchema,
  NormalizedAIRequest,
  normalizeAIRequest,
} from '../schemas/aiRequest.ts';
import {
  AIComparisonEntry,
  AIComparisonResult,
  AIExecutionResult,
  AIProviderResponse,
  AIQualityCriteria,
  AIResponseStatus,
  AINumericDivergence,
} from '../schemas/aiResponse.ts';
import { AIProviderError, normalizeUnknownError } from '../shared/errors.ts';
import { extractJson } from '../shared/http.ts';

const STATUS_TO_HTTP: Record<AIResponseStatus, number> = {
  success: 200,
  error: 502,
  timeout: 504,
  auth_error: 403,
  rate_limited: 429,
  unavailable: 503,
  blocked: 403,
};

const STATUS_TO_KIND: Record<
  AIResponseStatus,
  'auth' | 'rate_limit' | 'timeout' | 'unavailable' | 'invalid_response' | 'blocked' | 'unknown'
> = {
  success: 'unknown',
  error: 'unknown',
  timeout: 'timeout',
  auth_error: 'auth',
  rate_limited: 'rate_limit',
  unavailable: 'unavailable',
  blocked: 'blocked',
};

function failureResponse(params: {
  provider: AIProviderId;
  model: string;
  status: AIResponseStatus;
  message: string;
  task: AITaskType;
}): AIProviderResponse {
  return {
    provider: params.provider,
    model: params.model,
    response_text: '',
    status: params.status,
    execution_time: 0,
    token_usage: null,
    estimated_cost: null,
    tool_calls: [],
    error_message: params.message,
    task: params.task,
    timestamp: new Date().toISOString(),
  };
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9% ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

export function parseNumberToken(raw: string): number | null {
  let s = raw
    .trim()
    .replace(/^R\$\s*/i, '')
    .replace(/%$/, '')
    .replace(/\s/g, '');
  if (!s) return null;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length !== 3 ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) s = s.replace(/\./g, '');
    else if (parts[1]?.length === 3) s = s.replace('.', '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function extractLabeledNumbers(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  const re =
    /([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 _%/ºª.-]{2,48})\s*[:=]\s*(?:R\$\s*)?(-?\d[\d.,]*\d|-?\d)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const label = normalizeLabel(match[1]);
    const value = parseNumberToken(match[2]);
    if (!label || value === null) continue;
    if (!(label in result)) result[label] = value;
  }
  return result;
}

function evaluateQuality(
  response: AIProviderResponse,
  weights: AISettings['comparisonWeights']
): { criteria: AIQualityCriteria; score: number } {
  const text = response.response_text ?? '';
  const words = text.split(/\s+/).filter(Boolean).length;
  const hasContent = response.status === 'success' && text.trim().length > 0;
  const hasNumbers = /\d/.test(text);
  const hasStructure = /(^|\n)\s*([-*•]|\d+[.)]|#{1,4}\s|\|)/.test(text);
  const lengthScore = Math.min(1, words / 150);
  const latencyScore = Math.max(0, 1 - response.execution_time / 20_000);
  const criteria: AIQualityCriteria = {
    hasContent,
    hasNumbers,
    hasStructure,
    lengthScore: round(lengthScore),
    latencyScore: round(latencyScore),
  };
  const total =
    weights.content + weights.numbers + weights.structure + weights.length + weights.latency;
  const raw =
    (hasContent ? weights.content : 0) +
    (hasNumbers ? weights.numbers : 0) +
    (hasStructure ? weights.structure : 0) +
    lengthScore * weights.length +
    latencyScore * weights.latency;
  return { criteria, score: total > 0 ? Math.round((raw / total) * 100) : 0 };
}

function buildComparison(
  prompt: string,
  entries: AIComparisonEntry[],
  weights: AISettings['comparisonWeights']
): AIComparisonResult {
  void weights;
  const perProvider = entries.map((entry) => ({
    provider: entry.provider,
    numbers: extractLabeledNumbers(entry.response.response_text),
    text: entry.response.response_text,
    status: entry.response.status,
  }));

  const keys = new Set<string>();
  for (const item of perProvider) for (const key of Object.keys(item.numbers)) keys.add(key);

  const numericDivergences: AINumericDivergence[] = [];
  for (const key of keys) {
    const values: Record<string, number> = {};
    for (const item of perProvider) {
      if (key in item.numbers) values[item.provider] = item.numbers[key];
    }
    if (Object.keys(values).length < 2) continue;
    const nums = Object.values(values);
    const max = Math.max(...nums);
    const min = Math.min(...nums);
    const reference = Math.max(Math.abs(max), Math.abs(min), 1);
    const spreadPercent = round(((max - min) / reference) * 100, 1);
    numericDivergences.push({
      metric: key,
      values,
      spreadPercent,
      divergent: spreadPercent > 10,
    });
  }

  const numberCounts: Record<string, number> = {};
  for (const item of perProvider) {
    numberCounts[item.provider] = Object.keys(item.numbers).length;
  }
  const counts = Object.values(numberCounts);
  if (counts.length >= 2) {
    const max = Math.max(...counts);
    const min = Math.min(...counts);
    numericDivergences.push({
      metric: 'quantidade de métricas numéricas identificadas',
      values: numberCounts,
      spreadPercent: max > 0 ? round(((max - min) / max) * 100, 1) : 0,
      divergent: max > 0 && max - min >= Math.max(2, max * 0.5),
    });
  }

  numericDivergences.sort((a, b) => Number(b.divergent) - Number(a.divergent) || b.spreadPercent - a.spreadPercent);

  const conceptualNotes: string[] = [];
  const successful = perProvider.filter((item) => item.status === 'success');
  const failed = perProvider.filter((item) => item.status !== 'success');
  if (failed.length > 0) {
    conceptualNotes.push(
      `Provedores sem resposta válida: ${failed.map((f) => f.provider).join(', ')}.`
    );
  }
  const withNumbers = successful.filter((item) => Object.keys(item.numbers).length > 0);
  const withoutNumbers = successful.filter((item) => Object.keys(item.numbers).length === 0);
  if (withNumbers.length > 0 && withoutNumbers.length > 0) {
    conceptualNotes.push(
      `Respostas com números (${withNumbers.map((i) => i.provider).join(', ')}) diferem das sem números (${withoutNumbers
        .map((i) => i.provider)
        .join(', ')}).`
    );
  }
  const lengths = successful.map((item) => item.text.length);
  if (lengths.length >= 2) {
    const max = Math.max(...lengths);
    const min = Math.max(1, Math.min(...lengths));
    if (max / min >= 3) {
      conceptualNotes.push(
        'As respostas diferem bastante em extensão; verifique se a mais curta omitiu contexto relevante.'
      );
    }
  }
  const caveat = successful.filter((item) =>
    /(nao ha|não há|nao foi possivel|não foi possível|sem dados suficientes|limitad)/i.test(item.text)
  );
  if (caveat.length > 0 && caveat.length < successful.length) {
    conceptualNotes.push(
      `Somente ${caveat.map((i) => i.provider).join(', ')} declarou limitação dos dados; os demais responderam de forma assertiva.`
    );
  }
  conceptualNotes.push(
    'Nenhuma resposta é considerada correta apenas por vir de um provedor específico. Valide os números na fonte de dados.'
  );

  return {
    prompt,
    entries,
    numericDivergences,
    conceptualNotes,
    generatedAt: new Date().toISOString(),
  };
}

export class AIService {
  private readonly connectionStatuses = new Map<AIProviderId, ProviderConnectionStatus>();

  constructor(
    private readonly factory: AIProviderFactory,
    private readonly router: IntelligentRouter,
    private readonly fallback: FallbackManager,
    private readonly usage: UsageTracker,
    private readonly settingsStore: ProviderSettingsStore
  ) {}

  listProviders(): AIProviderPublicConfig[] {
    return AI_PROVIDER_IDS.map((id) => {
      const config = this.settingsStore.getProvider(id);
      const hasApiKey = this.factory.hasApiKey(id);
      let capabilities: AICapabilities;
      try {
        capabilities = this.factory.describe(id);
      } catch {
        capabilities = {
          provider: id,
          models: [config.model],
          capabilities: ['text'],
          supportsJsonMode: false,
          supportsToolCalling: false,
          maxContextTokens: null,
          modalities: ['text'],
        };
      }
      const connection =
        this.connectionStatuses.get(id) ??
        ({
          provider: id,
          status: hasApiKey ? 'unknown' : 'not_configured',
          checkedAt: null,
          latencyMs: null,
          model: config.model,
        } satisfies ProviderConnectionStatus);
      return {
        ...config,
        hasApiKey,
        configured: hasApiKey,
        capabilities,
        connection,
        usage: this.usage.getStats(id),
      };
    });
  }

  getConfig(): AISettings {
    return this.settingsStore.get();
  }

  updateConfig(patch: Partial<AISettings>): AISettings {
    return this.settingsStore.update(patch);
  }

  updateProvider(id: AIProviderId, patch: Partial<AISettings['providers'][AIProviderId]>) {
    return this.settingsStore.updateProvider(id, patch);
  }

  getUsage(): Record<string, AIProviderUsageStats> {
    const result: Record<string, AIProviderUsageStats> = {};
    for (const id of AI_PROVIDER_IDS) result[id] = this.usage.getStats(id);
    return result;
  }

  getCapabilities(): Record<string, AICapabilities> {
    const result: Record<string, AICapabilities> = {};
    for (const id of AI_PROVIDER_IDS) result[id] = this.factory.describe(id);
    return result;
  }

  async testProvider(id: AIProviderId): Promise<ProviderConnectionStatus> {
    const config = this.settingsStore.getProvider(id);
    if (!this.factory.hasApiKey(id)) {
      const status: ProviderConnectionStatus = {
        provider: id,
        status: 'not_configured',
        checkedAt: new Date().toISOString(),
        latencyMs: null,
        model: config.model,
        message: `Defina ${config.apiKeyEnv} no ambiente do servidor.`,
      };
      this.connectionStatuses.set(id, status);
      return status;
    }
    if (!config.enabled) {
      const status: ProviderConnectionStatus = {
        provider: id,
        status: 'unavailable',
        checkedAt: new Date().toISOString(),
        latencyMs: null,
        model: config.model,
        message: 'Provedor desativado nas configurações.',
      };
      this.connectionStatuses.set(id, status);
      return status;
    }
    const limit = this.usage.checkLimits(config);
    if (!limit.allowed) {
      const status: ProviderConnectionStatus = {
        provider: id,
        status: 'limit_reached',
        checkedAt: new Date().toISOString(),
        latencyMs: null,
        model: config.model,
        message: limit.reason,
      };
      this.connectionStatuses.set(id, status);
      return status;
    }
    const strategy = this.factory.create(id);
    const status = await strategy.checkConnection();
    this.connectionStatuses.set(id, status);
    return status;
  }

  private isPrivacyBlocked(request: NormalizedAIRequest, settings: AISettings): boolean {
    if (settings.sharingPolicy === 'allowed') return false;
    return !(settings.sharingPolicy === 'ask' && request.allowExternalSharing);
  }

  private async runProvider(
    id: AIProviderId,
    request: NormalizedAIRequest
  ): Promise<AIProviderResponse> {
    const settings = this.settingsStore.get();
    const config = settings.providers[id];
    if (!config.enabled) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: 'blocked',
        message: `${config.label} está desativado nas configurações de IA.`,
        task: request.task,
      });
    }
    if (!this.factory.hasApiKey(id)) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: 'unavailable',
        message: `${config.label} não está configurado (${config.apiKeyEnv} ausente).`,
        task: request.task,
      });
    }
    const limit = this.usage.checkLimits(config);
    if (!limit.allowed) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: 'rate_limited',
        message: limit.reason ?? 'Limite de uso atingido.',
        task: request.task,
      });
    }

    let response: AIProviderResponse;
    try {
      const strategy = this.factory.create(id);
      const context = new AIContext(strategy);
      switch (request.task) {
        case 'analyze_data':
          response = await context.analyzeData(request);
          break;
        case 'generate_sql':
          response = await context.generateSQL(request);
          break;
        case 'generate_python':
          response = await context.generatePython(request);
          break;
        case 'interpret_results':
          response = await context.interpretResults(request);
          break;
        default:
          response = await context.generateResponse(request);
      }
    } catch (err) {
      const normalized = normalizeUnknownError(id, err);
      response = failureResponse({
        provider: id,
        model: config.model,
        status:
          normalized.kind === 'auth'
            ? 'auth_error'
            : normalized.kind === 'rate_limit'
            ? 'rate_limited'
            : normalized.kind === 'timeout'
            ? 'timeout'
            : normalized.kind === 'blocked'
            ? 'blocked'
            : 'unavailable',
        message: normalized.message,
        task: request.task,
      });
    }
    this.usage.record(id, response);
    return response;
  }

  async execute(input: AIRequest): Promise<AIExecutionResult> {
    const request = normalizeAIRequest(input);
    const settings = this.settingsStore.get();
    const mode = request.mode ?? settings.mode;

    if (mode === 'compare') {
      const comparison = await this.compare({
        prompt: request.prompt,
        providers:
          request.providers.length > 0
            ? request.providers
            : AI_PROVIDER_IDS.filter((id) => this.factory.isConfigured(id)),
        systemInstruction: request.systemInstruction,
        jsonSchema: request.jsonSchema,
        temperature: request.temperature,
        maxOutputTokens: request.maxOutputTokens,
        allowExternalSharing: request.allowExternalSharing,
      });
      return {
        mode: 'manual',
        responses: comparison.entries.map((entry) => entry.response),
      };
    }

    if (this.isPrivacyBlocked(request, settings)) {
      const provider = request.provider ?? settings.defaultProvider;
      return {
        mode: mode === 'auto' ? 'auto' : 'manual',
        responses: [
          failureResponse({
            provider,
            model: settings.providers[provider].model,
            status: 'blocked',
            message:
              'O envio de dados para provedores externos de IA está bloqueado pela política de privacidade. Autorize explicitamente a operação ou ajuste a política em Configuração de IA.',
            task: request.task,
          }),
        ],
      };
    }

    if (mode === 'manual') {
      const provider = request.provider ?? settings.defaultProvider;
      const response = await this.fallback.run({
        primary: provider,
        candidates: [provider],
        allowFallback: false,
        mode: 'manual',
        run: (id) => this.runProvider(id, request),
      });
      return { mode: 'manual', responses: [response] };
    }

    const decision = this.router.select(request);
    const candidates = decision.candidates.map((candidate) => candidate.provider);
    const response = await this.fallback.run({
      primary: decision.provider,
      candidates,
      allowFallback: settings.allowFallback,
      mode: 'auto',
      run: (id) => this.runProvider(id, request),
    });
    return {
      mode: 'auto',
      routing: {
        provider: decision.provider,
        score: decision.score,
        reasons: decision.reasons,
        candidates: decision.candidates,
      },
      responses: [response],
    };
  }

  async compare(input: AICompareRequest): Promise<AIComparisonResult> {
    const settings = this.settingsStore.get();
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) throw new Error('O campo "prompt" é obrigatório para comparação.');

    const selected = [...new Set(input.providers)].filter(isAIProviderId);
    const providers =
      selected.length > 0
        ? selected
        : AI_PROVIDER_IDS.filter((id) => this.factory.isConfigured(id));
    if (providers.length === 0) {
      throw new AIProviderError({
        kind: 'unavailable',
        statusCode: 503,
        message: 'Nenhum provedor de IA configurado para comparação.',
      });
    }
    if (providers.length > 4) {
      throw new Error('Selecione no máximo quatro provedores para comparar.');
    }

    const entries: AIComparisonEntry[] = [];
    for (const provider of providers) {
      if (this.isPrivacyBlocked(
        normalizeAIRequest({
          prompt,
          provider,
          allowExternalSharing: input.allowExternalSharing,
        }),
        settings
      )) {
        entries.push({
          provider,
          response: failureResponse({
            provider,
            model: settings.providers[provider].model,
            status: 'blocked',
            message:
              'Envio de dados bloqueado pela política de privacidade. Autorize explicitamente a comparação.',
            task: 'generate_response',
          }),
          quality: {
            hasContent: false,
            hasNumbers: false,
            hasStructure: false,
            lengthScore: 0,
            latencyScore: 0,
          },
          qualityScore: 0,
        });
        continue;
      }

      const request = normalizeAIRequest({
        prompt,
        provider,
        mode: 'manual',
        systemInstruction: input.systemInstruction,
        jsonSchema: input.jsonSchema,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        allowExternalSharing: input.allowExternalSharing,
      });
      const response = await this.runProvider(provider, request);
      const quality = evaluateQuality(response, settings.comparisonWeights);
      entries.push({ provider, response, quality: quality.criteria, qualityScore: quality.score });
    }

    return buildComparison(prompt, entries, settings.comparisonWeights);
  }

  getRoutingPreview(request: AIRequest): RoutingDecision {
    return this.router.select(normalizeAIRequest(request));
  }
}

let singleton: AIService | null = null;

export function createDefaultAIService(): AIService {
  const settingsStore = new ProviderSettingsStore();
  const usageTracker = new UsageTracker();
  const registry = createDefaultProviderRegistry();
  const factory = new AIProviderFactory(registry, settingsStore, usageTracker);
  const router = new IntelligentRouter(factory, settingsStore, usageTracker);
  const fallback = new FallbackManager();
  return new AIService(factory, router, fallback, usageTracker, settingsStore);
}

export function getAIService(): AIService {
  if (!singleton) singleton = createDefaultAIService();
  return singleton;
}

/** Limpa o singleton (usado apenas em testes). */
export function resetAIServiceForTests(): void {
  singleton = null;
}

export interface AIJsonResult<T> {
  data: T;
  provider: AIProviderId;
  model: string;
  response: AIProviderResponse;
}

/**
 * Ponto único usado pelos agentes/helpers existentes para obter JSON de uma IA.
 * Mantém a assinatura simples e delega toda a seleção/fallback ao AIService.
 */
export async function generateJsonWithAI<T>(params: {
  agentRole?: AIAgentRole;
  task?: AITaskType;
  category?: AITaskCategory;
  systemInstruction: string;
  prompt: string;
  schema: JsonSchema;
  provider?: AIProviderId;
  mode?: AIExecutionMode;
  allowExternalSharing?: boolean;
}): Promise<AIJsonResult<T>> {
  const service = getAIService();
  const result = await service.execute({
    task: params.task ?? 'generate_response',
    category: params.category ?? 'general_question',
    agentRole: params.agentRole,
    systemInstruction: params.systemInstruction,
    prompt: params.prompt,
    jsonSchema: params.schema,
    provider: params.provider,
    mode: params.mode,
    allowExternalSharing: params.allowExternalSharing,
  });

  const response =
    result.responses.find((item) => item.status === 'success') ?? result.responses[0];
  if (!response || response.status !== 'success') {
    throw new AIProviderError({
      provider: response?.provider,
      kind: response ? STATUS_TO_KIND[response.status] : 'unknown',
      statusCode: response ? STATUS_TO_HTTP[response.status] : 502,
      message: response?.error_message || 'Nenhum provedor de IA conseguiu responder.',
    });
  }
  const data = extractJson<T>(response.response_text);
  if (data === null) {
    throw new AIProviderError({
      provider: response.provider,
      kind: 'invalid_response',
      statusCode: 502,
      message: 'O provedor de IA não retornou um JSON válido.',
    });
  }
  return { data, provider: response.provider, model: response.model, response };
}
