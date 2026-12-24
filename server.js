// server.ts
import "dotenv/config";
import crypto7 from "node:crypto";
import { execFile as execFile3 } from "node:child_process";
import fs14 from "node:fs";
import os from "node:os";
import path14 from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import multer from "multer";

// server/geminiAgent.ts
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
var DEFAULT_ANALYTICS_SCRIPT = path.resolve(process.cwd(), "python", "analytics_tools.py");
var GEMINI_MODEL = "gemini-helium";
var MAX_TOOL_ITERATIONS = 5;
var FILTER_ITEM_SCHEMA = {
  type: "object",
  properties: {
    column: { type: "string" },
    op: {
      type: "string",
      enum: ["eq", "neq", "contains", "gt", "gte", "lt", "lte", "is_null", "not_null"]
    },
    value: { type: "string" }
  },
  required: ["column", "op"]
};
var GEMINI_TOOLS = [
  {
    type: "function",
    name: "get_dataset_metadata",
    description: "Consulta metadados reais da base ativa: quantidade de linhas e colunas, nomes das colunas, tipos inferidos, contagem de nulos, valores \xFAnicos, amostras e pontua\xE7\xE3o de qualidade. Sempre chame primeiro quando precisar confirmar quais colunas existem.",
    parameters: {
      type: "object",
      properties: {}
    }
  },
  {
    type: "function",
    name: "get_descriptive_statistics",
    description: "Calcula estat\xEDsticas descritivas reais em Pandas (m\xE9dia, mediana, desvio padr\xE3o, m\xEDnimo, Q1, Q3, m\xE1ximo, soma, outliers IQR para num\xE9ricas e top categorias para texto).",
    parameters: {
      type: "object",
      properties: {
        columns: {
          type: "array",
          items: { type: "string" },
          description: "Lista opcional de nomes de colunas para detalhar."
        }
      }
    }
  },
  {
    type: "function",
    name: "aggregate_data",
    description: "Executa agrupamento (GROUP BY) e agrega\xE7\xE3o real em Pandas. Ideal para rankings como produto mais vendido, melhor vendedor, faturamento por regi\xE3o, m\xE9dia por categoria, ou totais filtrados.",
    parameters: {
      type: "object",
      properties: {
        group_by: {
          type: "string",
          description: "Coluna categ\xF3rica ou dimens\xE3o pela qual agrupar (ex: produto, vendedor, regiao). Omita apenas para agrega\xE7\xE3o global."
        },
        metric: {
          type: "string",
          description: 'Coluna num\xE9rica a agregar (ex: receita, quantidade, valor). Omita se agg for "count" de linhas.'
        },
        agg: {
          type: "string",
          enum: ["sum", "mean", "count", "min", "max", "median", "nunique"],
          description: "Fun\xE7\xE3o de agrega\xE7\xE3o Pandas."
        },
        sort_order: {
          type: "string",
          enum: ["desc", "asc"],
          description: "Ordena\xE7\xE3o do resultado (desc para maiores, asc para menores)."
        },
        limit: {
          type: "number",
          description: "Quantidade m\xE1xima de grupos retornados (1 a 50, padr\xE3o 10)."
        },
        filters: {
          type: "array",
          description: "Filtros opcionais antes de agregar.",
          items: FILTER_ITEM_SCHEMA
        }
      },
      required: ["agg"]
    }
  },
  {
    type: "function",
    name: "analyze_time_series",
    description: "Analisa evolu\xE7\xE3o temporal real em Pandas usando uma coluna de data: faturamento por m\xEAs, compara\xE7\xE3o dos \xFAltimos N per\xEDodos, pico, menor per\xEDodo, varia\xE7\xE3o percentual e tend\xEAncia linear (crescimento, queda ou estabilidade).",
    parameters: {
      type: "object",
      properties: {
        date_column: {
          type: "string",
          description: "Nome exato da coluna de data na base."
        },
        metric_column: {
          type: "string",
          description: 'Nome da coluna num\xE9rica para agregar no tempo (opcional se agg="count").'
        },
        agg: {
          type: "string",
          enum: ["sum", "mean", "count", "median"],
          description: "Agrega\xE7\xE3o por per\xEDodo."
        },
        granularity: {
          type: "string",
          enum: ["day", "month", "quarter", "year"],
          description: "Granularidade temporal desejada."
        },
        last_n_periods: {
          type: "number",
          description: "Limita aos \xFAltimos N per\xEDodos (ex: 6 para \xFAltimos seis meses)."
        }
      },
      required: ["date_column"]
    }
  },
  {
    type: "function",
    name: "detect_data_quality_issues",
    description: "Executa auditoria completa de qualidade em Pandas: valores nulos por coluna, linhas duplicadas, espa\xE7os extras, varia\xE7\xF5es de mai\xFAsculas/min\xFAsculas, tipos mistos, datas inv\xE1lidas e outliers.",
    parameters: {
      type: "object",
      properties: {}
    }
  },
  {
    type: "function",
    name: "filter_and_preview_rows",
    description: "Filtra, ordena e exibe registros reais (at\xE9 25 linhas) para inspecionar casos espec\xEDficos.",
    parameters: {
      type: "object",
      properties: {
        columns: { type: "array", items: { type: "string" } },
        sort_by: { type: "string" },
        sort_order: { type: "string", enum: ["asc", "desc"] },
        limit: { type: "number" },
        filters: {
          type: "array",
          items: FILTER_ITEM_SCHEMA
        }
      }
    }
  },
  {
    type: "function",
    name: "compute_correlations",
    description: "Calcula a matriz real de correla\xE7\xE3o de Pearson entre colunas num\xE9ricas para identificar rela\xE7\xF5es estat\xEDsticas.",
    parameters: {
      type: "object",
      properties: {
        columns: {
          type: "array",
          items: { type: "string" },
          description: "Lista opcional de colunas num\xE9ricas."
        }
      }
    }
  }
];
var ALLOWED_TOOL_NAMES = new Set(GEMINI_TOOLS.map((t) => t.name));
function runPythonTool(toolName, currentCsv, args, scriptPath = DEFAULT_ANALYTICS_SCRIPT) {
  if (!ALLOWED_TOOL_NAMES.has(toolName)) {
    return Promise.resolve({ error: `Ferramenta n\xE3o autorizada: ${toolName}` });
  }
  return new Promise((resolve) => {
    const child = execFile(
      "python3",
      [scriptPath, "--tool", toolName],
      { timeout: 45e3, maxBuffer: 15 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = "Falha ao executar an\xE1lise em Python/Pandas.";
          if (stderr) {
            try {
              const parsed = JSON.parse(stderr.trim());
              if (parsed?.error) message = String(parsed.error);
            } catch {
              message = stderr.trim().slice(0, 260) || message;
            }
          }
          resolve({ error: message });
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          if (!parsed.ok) {
            resolve({ error: parsed.error || "Erro ao executar ferramenta." });
            return;
          }
          resolve(parsed.result || {});
        } catch {
          resolve({ error: "Resposta inv\xE1lida da ferramenta Python/Pandas." });
        }
      }
    );
    child.stdin?.write(JSON.stringify({ currentCsv, arguments: args }));
    child.stdin?.end();
  });
}
var cachedClient = null;
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "A vari\xE1vel de ambiente GEMINI_API_KEY n\xE3o est\xE1 configurada no servidor. Verifique o painel Settings > Secrets."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient;
}
function isRetryableError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded)\b/i.test(msg);
}
async function callWithRetry(fn, maxRetries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isRetryableError(err)) {
        const waitMs = 600 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}
function formatGeminiError(err) {
  const raw = err instanceof Error ? err.message : String(err);
  const customStatus = err?.statusCode;
  if (customStatus) return { status: customStatus, message: raw };
  if (/API_KEY_INVALID|PERMISSION_DENIED|\b403\b|invalid api key/i.test(raw)) {
    return {
      status: 403,
      message: "A chave da API Gemini parece inv\xE1lida ou sem permiss\xE3o. Verifique GEMINI_API_KEY em Settings > Secrets."
    };
  }
  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(raw)) {
    return {
      status: 429,
      message: "Limite de requisi\xE7\xF5es da API Gemini atingido temporariamente. Aguarde alguns instantes e tente novamente."
    };
  }
  if (/NOT_FOUND|\b404\b/i.test(raw)) {
    return {
      status: 404,
      message: "Modelo Gemini indispon\xEDvel no endpoint configurado."
    };
  }
  if (/timeout|ETIMEDOUT|ECONNRESET|fetch failed/i.test(raw)) {
    return {
      status: 504,
      message: "Tempo esgotado ao comunicar com a API Gemini. Tente novamente."
    };
  }
  return {
    status: 502,
    message: `Erro ao processar solicita\xE7\xE3o no Gemini: ${raw.slice(0, 240)}`
  };
}
function summarizeToolResult(toolName, result) {
  if (result.error) return `Aviso: ${String(result.error)}`;
  if (toolName === "get_dataset_metadata") {
    return `${result.rowCount ?? 0} linhas, ${result.columnCount ?? 0} colunas, qualidade ${result.qualityScore ?? 0}%`;
  }
  if (toolName === "aggregate_data") {
    return `Agrupado por ${result.groupBy ?? "geral"} (${result.agg ?? ""}) \xB7 ${result.totalShown ?? 1} resultado(s)`;
  }
  if (toolName === "analyze_time_series") {
    return `${result.periodsAnalyzed ?? 0} per\xEDodos (${result.granularity ?? "month"}) \xB7 tend\xEAncia de ${result.trendDirection ?? "\u2014"}`;
  }
  if (toolName === "detect_data_quality_issues") {
    return `Qualidade ${result.qualityScore ?? 0}% \xB7 ${result.totalNullCount ?? 0} nulos \xB7 ${result.duplicateRowCount ?? 0} duplicadas`;
  }
  if (toolName === "get_descriptive_statistics") {
    const n = Array.isArray(result.numericStats) ? result.numericStats.length : 0;
    return `Estat\xEDsticas de ${n} coluna(s) num\xE9rica(s)`;
  }
  if (toolName === "compute_correlations") {
    const p = Array.isArray(result.topPairs) ? result.topPairs.length : 0;
    return `${p} par(es) de correla\xE7\xE3o calculados`;
  }
  if (toolName === "filter_and_preview_rows") {
    return `${result.shownRowCount ?? 0} de ${result.matchedRowCount ?? 0} linhas exibidas`;
  }
  return "Executado com sucesso";
}
function extractAttachmentsFromToolResult(result, attachments) {
  if (result.error) return;
  const chart = result.chart;
  if (chart && Array.isArray(chart.data) && chart.data.length > 0) {
    const existingCharts = attachments.filter((a) => a.type === "chart").length;
    if (existingCharts < 2) {
      attachments.push({
        type: "chart",
        title: chart.title,
        chartType: chart.chartType || "bar",
        seriesLabels: { primary: chart.primaryLabel || "Valor" },
        chartData: chart.data
      });
    }
  }
  const table = result.table;
  if (table && Array.isArray(table.columns) && Array.isArray(table.rows) && table.rows.length > 0) {
    const existingTables = attachments.filter((a) => a.type === "table").length;
    if (existingTables < 2) {
      attachments.push({
        type: "table",
        title: table.title,
        columns: table.columns,
        rows: table.rows.slice(0, 12)
      });
    }
  }
}
async function runDataAgent(params) {
  const start = performance.now();
  const ai = getGeminiClient();
  const hasDataset = Boolean(
    params.datasetMeta && params.currentCsvPath && fs.existsSync(params.currentCsvPath)
  );
  const systemInstruction = hasDataset ? [
    "Voc\xEA \xE9 o DATA AI AGENT, um analista de dados s\xEAnior que responde sempre em portugu\xEAs do Brasil claro, objetivo e profissional.",
    "REGRAS INEGOCI\xC1VEIS:",
    "1. NUNCA invente n\xFAmeros, rankings, datas, tend\xEAncias, gr\xE1ficos ou conclus\xF5es. Todo n\xFAmero citado DEVE vir dos resultados reais das ferramentas Python/Pandas ou dos metadados abaixo.",
    "2. Sempre que a pergunta exigir c\xE1lculos, compara\xE7\xF5es, rankings, s\xE9ries temporais, auditoria de qualidade ou correla\xE7\xF5es, solicite as ferramentas reais (aggregate_data, analyze_time_series, detect_data_quality_issues, get_descriptive_statistics, compute_correlations, filter_and_preview_rows).",
    "3. Antes de responder sobre colunas espec\xEDficas, verifique se elas realmente existem nos metadados. Se a base N\xC3O tiver coluna ou dados suficientes para responder (ex.: perguntar sobre vendedor quando n\xE3o existe coluna de vendedor), informe isso com total transpar\xEAncia e liste as colunas dispon\xEDveis.",
    "4. Mantenha o contexto da conversa para perguntas complementares.",
    "5. Estruture a resposta de forma limpa e escane\xE1vel: resposta direta primeiro, depois os principais achados com n\xFAmeros formatados no padr\xE3o brasileiro (ex.: 1.234,56) e, se aplic\xE1vel, limita\xE7\xF5es ou pr\xF3ximos passos.",
    "",
    `BASE ATIVA: "${params.datasetMeta.name}" (${params.datasetMeta.originalFileName}, ${params.datasetMeta.sizeLabel})`,
    `METADADOS REAIS:`,
    JSON.stringify(params.datasetMeta.geminiContext)
  ].join("\n") : [
    "Voc\xEA \xE9 o DATA AI AGENT, um analista de dados profissional que responde em portugu\xEAs do Brasil.",
    "No momento N\xC3O h\xE1 nenhuma base de dados real carregada nesta sess\xE3o.",
    'Informe claramente ao usu\xE1rio que \xE9 necess\xE1rio importar um arquivo CSV, XLSX ou XLS na p\xE1gina "Importar dados" para que voc\xEA possa realizar an\xE1lises reais com Python/Pandas. Nunca invente dados ou exemplos simulados como se fossem resultados reais.'
  ].join("\n");
  const historyBlocks = params.history.slice(-10).map((msg) => ({
    type: msg.role === "user" ? "user_input" : "model_output",
    content: [{ type: "text", text: msg.content }]
  }));
  let runningInput = [
    ...historyBlocks,
    { type: "user_input", content: [{ type: "text", text: params.question }] }
  ];
  const attachments = [];
  const toolTrace = [];
  const activeTools = hasDataset ? GEMINI_TOOLS : void 0;
  let finalText = "";
  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    const interaction = await callWithRetry(
      () => ai.interactions.create({
        model: GEMINI_MODEL,
        input: runningInput,
        system_instruction: systemInstruction,
        tools: activeTools,
        store: false
      })
    );
    const steps = interaction.steps ?? [];
    const functionCalls = steps.filter(
      (step) => step.type === "function_call"
    );
    if (functionCalls.length === 0 || !hasDataset || !params.currentCsvPath) {
      finalText = interaction.output_text?.trim() || "";
      break;
    }
    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const callArgs = call.arguments && typeof call.arguments === "object" ? call.arguments : {};
        const output = await runPythonTool(
          call.name,
          params.currentCsvPath,
          callArgs,
          params.analyticsScriptPath
        );
        toolTrace.push({
          tool: call.name,
          arguments: callArgs,
          ok: !output.error,
          summary: summarizeToolResult(call.name, output)
        });
        extractAttachmentsFromToolResult(output, attachments);
        return {
          type: "function_result",
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output)
        };
      })
    );
    runningInput = [...runningInput, ...steps, ...resultSteps];
    if (interaction.output_text?.trim()) {
      finalText = interaction.output_text.trim();
    }
  }
  if (!finalText) {
    finalText = "Consultei os dados dispon\xEDveis, mas n\xE3o obtive uma conclus\xE3o textual completa do modelo. Reformule a pergunta de forma mais espec\xEDfica ou tente novamente.";
  }
  return {
    reply: finalText,
    attachments,
    toolTrace,
    model: GEMINI_MODEL,
    durationMs: Math.round(performance.now() - start)
  };
}

// server/orchestrator.ts
import crypto from "node:crypto";
import { execFile as execFile2 } from "node:child_process";
import fs4 from "node:fs";

// server/ai/context/aiContext.ts
var AIContext = class {
  constructor(strategy) {
    this.strategy = strategy;
  }
  setStrategy(strategy) {
    this.strategy = strategy;
  }
  getStrategy() {
    return this.strategy;
  }
  get providerId() {
    return this.strategy.id;
  }
  generateResponse(request) {
    return this.strategy.generateResponse(request);
  }
  analyzeData(request) {
    return this.strategy.analyzeData(request);
  }
  generateSQL(request) {
    return this.strategy.generateSQL(request);
  }
  generatePython(request) {
    return this.strategy.generatePython(request);
  }
  interpretResults(request) {
    return this.strategy.interpretResults(request);
  }
  checkConnection() {
    return this.strategy.checkConnection();
  }
  getCapabilities() {
    return this.strategy.getCapabilities();
  }
};

// server/ai/schemas/providerConfig.ts
var AI_PROVIDER_IDS = [
  "gemini",
  "claude",
  "deepseek",
  "openai"
];
function isMemberOf(allowed, value) {
  return typeof value === "string" && allowed.includes(value);
}
function isAIProviderId(value) {
  return isMemberOf(AI_PROVIDER_IDS, value);
}
var AI_TASK_CATEGORIES = [
  "general_question",
  "data_analysis",
  "sql_generation",
  "python_generation",
  "statistical_interpretation",
  "executive_report",
  "complex_reasoning"
];
var AI_AGENT_ROLES = [
  "orchestrator",
  "sql_agent",
  "python_agent",
  "viz_agent",
  "analyst_agent"
];
function isAIAgentRole(value) {
  return isMemberOf(AI_AGENT_ROLES, value);
}

// server/ai/shared/errors.ts
var STATUS_BY_KIND = {
  auth: 403,
  rate_limit: 429,
  timeout: 504,
  unavailable: 503,
  invalid_response: 502,
  blocked: 403,
  unknown: 502
};
var AIProviderError = class extends Error {
  constructor(params) {
    super(params.message, params.cause ? { cause: params.cause } : void 0);
    this.name = "AIProviderError";
    this.kind = params.kind ?? "unknown";
    this.provider = params.provider;
    this.statusCode = params.statusCode ?? STATUS_BY_KIND[this.kind];
    this.retryable = params.retryable ?? ["rate_limit", "timeout", "unavailable"].includes(this.kind);
  }
};
function mapHttpError(provider, status, body) {
  const detail = body.trim().slice(0, 240);
  if (status === 401 || status === 403) {
    return new AIProviderError({
      provider,
      kind: "auth",
      message: `Falha de autentica\xE7\xE3o na API de ${provider}. Verifique a chave configurada no servidor. ${detail}`.trim()
    });
  }
  if (status === 429) {
    return new AIProviderError({
      provider,
      kind: "rate_limit",
      message: `Limite de requisi\xE7\xF5es atingido em ${provider}. Aguarde e tente novamente. ${detail}`.trim()
    });
  }
  if (status === 408 || status === 504) {
    return new AIProviderError({
      provider,
      kind: "timeout",
      message: `Tempo esgotado ao comunicar com ${provider}.`
    });
  }
  if (status >= 500) {
    return new AIProviderError({
      provider,
      kind: "unavailable",
      message: `${provider} est\xE1 indispon\xEDvel no momento (HTTP ${status}). ${detail}`.trim()
    });
  }
  return new AIProviderError({
    provider,
    kind: "unknown",
    message: `Erro da API de ${provider} (HTTP ${status}). ${detail}`.trim()
  });
}
function normalizeUnknownError(provider, err) {
  if (err instanceof AIProviderError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (/abort|timeout|timed out|ETIMEDOUT/i.test(raw)) {
    return new AIProviderError({
      provider,
      kind: "timeout",
      message: `Tempo esgotado ao comunicar com o provedor de IA.`,
      cause: err
    });
  }
  if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(raw)) {
    return new AIProviderError({
      provider,
      kind: "unavailable",
      message: `N\xE3o foi poss\xEDvel conectar ao provedor de IA: ${raw.slice(0, 200)}`,
      cause: err
    });
  }
  return new AIProviderError({
    provider,
    kind: "unknown",
    message: raw.slice(0, 300) || "Erro desconhecido ao chamar o provedor de IA.",
    cause: err
  });
}

// server/ai/factory/aiProviderFactory.ts
var AIProviderFactory = class {
  constructor(registry, settingsStore, usageTracker) {
    this.registry = registry;
    this.settingsStore = settingsStore;
    this.usageTracker = usageTracker;
  }
  hasApiKey(id) {
    const config = this.settingsStore.getProvider(id);
    return Boolean(process.env[config.apiKeyEnv]?.trim());
  }
  isEnabled(id) {
    return this.settingsStore.getProvider(id).enabled;
  }
  isConfigured(id) {
    return this.isEnabled(id) && this.hasApiKey(id);
  }
  getRuntimeConfig(id) {
    const config = this.settingsStore.getProvider(id);
    const apiKey = process.env[config.apiKeyEnv]?.trim() ?? "";
    return {
      id,
      model: config.model,
      apiKey,
      baseUrl: config.baseUrl,
      timeoutMs: this.settingsStore.get().requestTimeoutMs,
      inputCostPerMillion: config.inputCostPerMillion,
      outputCostPerMillion: config.outputCostPerMillion
    };
  }
  create(id) {
    const config = this.settingsStore.getProvider(id);
    if (!config.enabled) {
      throw new AIProviderError({
        provider: id,
        kind: "blocked",
        statusCode: 503,
        message: `O provedor ${config.label} est\xE1 desativado nas configura\xE7\xF5es de IA.`
      });
    }
    if (!this.hasApiKey(id)) {
      throw new AIProviderError({
        provider: id,
        kind: "unavailable",
        statusCode: 503,
        message: `O provedor ${config.label} n\xE3o est\xE1 configurado. Defina ${config.apiKeyEnv} no ambiente do servidor.`
      });
    }
    const limit = this.usageTracker.checkLimits(config);
    if (!limit.allowed) {
      throw new AIProviderError({
        provider: id,
        kind: "rate_limit",
        message: limit.reason ?? "Limite de uso atingido."
      });
    }
    return this.registry.create(id, this.getRuntimeConfig(id));
  }
  /** Cria a estratégia apenas para consultar capacidades, sem exigir credencial. */
  describe(id) {
    return this.registry.create(id, this.getRuntimeConfig(id)).getCapabilities();
  }
  availableIds() {
    return AI_PROVIDER_IDS.filter((id) => this.isConfigured(id));
  }
};

// server/ai/fallback/fallbackManager.ts
var FALLBACK_ELIGIBLE = /* @__PURE__ */ new Set([
  "unavailable",
  "timeout",
  "rate_limited",
  "auth_error",
  "error"
]);
var FallbackManager = class {
  async run(params) {
    const order = [params.primary, ...params.candidates.filter((id) => id !== params.primary)];
    const attempts = [];
    let last = null;
    for (const provider of order) {
      const response = await params.run(provider);
      last = response;
      attempts.push({
        provider,
        status: response.status,
        execution_time: response.execution_time,
        error_message: response.error_message
      });
      if (response.status === "success") {
        return {
          ...response,
          fallback_from: provider !== params.primary ? params.primary : void 0,
          attempts
        };
      }
      const canContinue = params.allowFallback && params.mode === "auto" && FALLBACK_ELIGIBLE.has(response.status);
      if (!canContinue) {
        return { ...response, attempts };
      }
    }
    return { ...last, attempts };
  }
};

// server/ai/router/intelligentRouter.ts
var CATEGORY_REQUIREMENTS = {
  general_question: ["text"],
  data_analysis: ["analysis", "text"],
  sql_generation: ["sql", "text"],
  python_generation: ["python", "text"],
  statistical_interpretation: ["interpretation", "text"],
  executive_report: ["report", "text"],
  complex_reasoning: ["reasoning", "text"]
};
var IntelligentRouter = class {
  constructor(factory, settingsStore, usageTracker) {
    this.factory = factory;
    this.settingsStore = settingsStore;
    this.usageTracker = usageTracker;
  }
  ranking(request) {
    const settings = this.settingsStore.get();
    const required = CATEGORY_REQUIREMENTS[request.category] ?? ["text"];
    const rule = settings.routingRules[request.category] ?? [];
    const assignment = request.agentRole ? settings.agentAssignments[request.agentRole] : "auto";
    const ids = this.factory.availableIds();
    if (ids.length === 0) {
      throw new AIProviderError({
        kind: "unavailable",
        statusCode: 503,
        message: "Nenhum provedor de IA habilitado e configurado. Defina ao menos uma chave de API no ambiente do servidor (GEMINI_API_KEY, ANTHROPIC_API_KEY, DEEPSEEK_API_KEY ou OPENAI_API_KEY)."
      });
    }
    const candidates = [];
    for (const id of ids) {
      const config = settings.providers[id];
      const limit = this.usageTracker.checkLimits(config);
      if (!limit.allowed) continue;
      const capabilities = this.factory.describe(id).capabilities;
      const stats = this.usageTracker.getStats(id);
      const reasons = [];
      let score = 0;
      for (const capability of required) {
        if (capabilities.includes(capability)) {
          score += 25;
          reasons.push(`Capacidade ${capability} atendida`);
        } else {
          score -= 30;
          reasons.push(`Capacidade ${capability} ausente`);
        }
      }
      if (assignment !== "auto" && assignment === id) {
        score += 200;
        reasons.push("Atribui\xE7\xE3o configurada para este agente");
      }
      const ruleIndex = rule.indexOf(id);
      if (ruleIndex >= 0) {
        score += 50 - ruleIndex * 10;
        reasons.push(`Regra de roteamento para ${request.category} (posi\xE7\xE3o ${ruleIndex + 1})`);
      }
      score += config.priority * 2;
      reasons.push(`Prioridade configurada ${config.priority}`);
      if (stats.calls > 0) {
        const failureRate = stats.failures / stats.calls;
        if (failureRate > 0) {
          const penalty = Math.round(failureRate * 40);
          score -= penalty;
          reasons.push(`Taxa de falhas ${(failureRate * 100).toFixed(0)}% (\u2212${penalty})`);
        }
      }
      if (stats.lastError && stats.failures > stats.successes) {
        score -= 15;
        reasons.push("\xDAltimo estado conhecido indica indisponibilidade");
      }
      if (stats.avgLatencyMs > 0) {
        const latencyScore = Math.max(0, 15 - stats.avgLatencyMs / 1e3);
        score += latencyScore;
        reasons.push(`Lat\xEAncia m\xE9dia ${stats.avgLatencyMs} ms (+${latencyScore.toFixed(1)})`);
      } else {
        score += 7.5;
        reasons.push("Sem hist\xF3rico de lat\xEAncia (neutro)");
      }
      const estimatedCost = 1500 / 1e6 * config.inputCostPerMillion + 700 / 1e6 * config.outputCostPerMillion;
      score -= estimatedCost;
      reasons.push(`Custo estimado por chamada US$ ${estimatedCost.toFixed(5)}`);
      candidates.push({ provider: id, score: Math.round(score * 100) / 100, reasons });
    }
    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const pa = settings.providers[a.provider].priority;
      const pb = settings.providers[b.provider].priority;
      if (pb !== pa) return pb - pa;
      return a.provider.localeCompare(b.provider);
    });
    if (candidates.length === 0) {
      throw new AIProviderError({
        kind: "rate_limit",
        statusCode: 429,
        message: "Todos os provedores configurados atingiram limites de uso ou or\xE7amento. Ajuste os limites em Configura\xE7\xE3o de IA."
      });
    }
    return candidates;
  }
  select(request) {
    const candidates = this.ranking(request);
    const [best] = candidates;
    return {
      provider: best.provider,
      score: best.score,
      reasons: best.reasons,
      candidates
    };
  }
  rank(request) {
    return this.ranking(request);
  }
};

// server/ai/config/providerSettingsStore.ts
import fs2 from "node:fs";
import path2 from "node:path";
function envValue(name) {
  const value = process.env[name]?.trim();
  return value || void 0;
}
var DEFAULT_PROVIDER_LIMITS = {
  enabled: true,
  maxRequestsPerDay: 500,
  monthlyBudgetUsd: 20
};
var ALLOWED_MODES = ["manual", "auto", "compare"];
var ALLOWED_SHARING_POLICIES = ["blocked", "ask", "allowed"];
var COMPARISON_WEIGHT_KEYS = ["content", "numbers", "structure", "length", "latency"];
function buildDefaultProviderConfig(params) {
  return {
    id: params.id,
    label: params.label,
    ...DEFAULT_PROVIDER_LIMITS,
    model: envValue(params.modelEnv) ?? params.defaultModel,
    apiKeyEnv: params.apiKeyEnv,
    baseUrl: envValue(params.baseUrlEnv) ?? params.defaultBaseUrl,
    priority: params.priority,
    inputCostPerMillion: params.inputCostPerMillion,
    outputCostPerMillion: params.outputCostPerMillion
  };
}
function defaultAISettings() {
  const providers = {
    gemini: buildDefaultProviderConfig({
      id: "gemini",
      label: "Google Gemini",
      modelEnv: "GEMINI_MODEL",
      defaultModel: "gemini-helium",
      apiKeyEnv: "GEMINI_API_KEY",
      baseUrlEnv: "GEMINI_BASE_URL",
      defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
      priority: 8,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6
    }),
    claude: buildDefaultProviderConfig({
      id: "claude",
      label: "Claude (Anthropic)",
      modelEnv: "ANTHROPIC_MODEL",
      defaultModel: "claude-sonnet-4-5",
      apiKeyEnv: "ANTHROPIC_API_KEY",
      baseUrlEnv: "ANTHROPIC_BASE_URL",
      defaultBaseUrl: "https://api.anthropic.com",
      priority: 7,
      inputCostPerMillion: 3,
      outputCostPerMillion: 15
    }),
    deepseek: buildDefaultProviderConfig({
      id: "deepseek",
      label: "DeepSeek",
      modelEnv: "DEEPSEEK_MODEL",
      defaultModel: "deepseek-chat",
      apiKeyEnv: "DEEPSEEK_API_KEY",
      baseUrlEnv: "DEEPSEEK_BASE_URL",
      defaultBaseUrl: "https://api.deepseek.com",
      priority: 6,
      inputCostPerMillion: 0.27,
      outputCostPerMillion: 1.1
    }),
    openai: buildDefaultProviderConfig({
      id: "openai",
      label: "ChatGPT (OpenAI)",
      modelEnv: "OPENAI_MODEL",
      defaultModel: "gpt-4o-mini",
      apiKeyEnv: "OPENAI_API_KEY",
      baseUrlEnv: "OPENAI_BASE_URL",
      defaultBaseUrl: "https://api.openai.com/v1",
      priority: 7,
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6
    })
  };
  const agentAssignments = Object.fromEntries(
    AI_AGENT_ROLES.map((role) => [role, "auto"])
  );
  return {
    mode: "auto",
    defaultProvider: "gemini",
    providers,
    agentAssignments,
    routingRules: {},
    allowFallback: true,
    sharingPolicy: "ask",
    requestTimeoutMs: 6e4,
    comparisonWeights: { content: 0.3, numbers: 0.2, structure: 0.2, length: 0.15, latency: 0.15 }
  };
}
function defaultSettingsFilePath() {
  return path2.resolve(process.cwd(), "data", "ai", "providers.json");
}
function clampNumber(value, min, max, fallback) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function sanitizeProviderConfig(base, patch) {
  if (!patch) return { ...base };
  return {
    ...base,
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : base.enabled,
    model: typeof patch.model === "string" && patch.model.trim() ? patch.model.trim().slice(0, 120) : base.model,
    priority: clampNumber(patch.priority, 0, 100, base.priority),
    maxRequestsPerDay: Math.round(
      clampNumber(patch.maxRequestsPerDay, 0, 1e5, base.maxRequestsPerDay)
    ),
    monthlyBudgetUsd: clampNumber(patch.monthlyBudgetUsd, 0, 1e5, base.monthlyBudgetUsd),
    inputCostPerMillion: clampNumber(
      patch.inputCostPerMillion,
      0,
      1e4,
      base.inputCostPerMillion
    ),
    outputCostPerMillion: clampNumber(
      patch.outputCostPerMillion,
      0,
      1e4,
      base.outputCostPerMillion
    )
  };
}
function pickAllowed(value, allowed, fallback) {
  return typeof value === "string" && allowed.includes(value) ? value : fallback;
}
function mergeAgentAssignments(base, incoming) {
  const result = { ...base };
  if (incoming && typeof incoming === "object") {
    for (const [role, value] of Object.entries(incoming)) {
      if (isAIAgentRole(role) && (value === "auto" || isAIProviderId(value))) {
        result[role] = value;
      }
    }
  }
  return result;
}
function mergeRoutingRules(base, incoming) {
  const result = { ...base };
  if (incoming && typeof incoming === "object") {
    const record = incoming;
    for (const category of AI_TASK_CATEGORIES) {
      const list = record[category];
      if (Array.isArray(list)) {
        result[category] = list.filter(isAIProviderId);
      }
    }
  }
  return result;
}
function mergeComparisonWeights(base, incoming) {
  if (!incoming || typeof incoming !== "object") return { ...base };
  const result = { ...base };
  for (const key of COMPARISON_WEIGHT_KEYS) {
    result[key] = clampNumber(incoming[key], 0, 1, base[key]);
  }
  return result;
}
function mergeSettings(base, patch) {
  const providers = {};
  const incomingProviders = patch.providers && typeof patch.providers === "object" ? patch.providers : void 0;
  for (const id of AI_PROVIDER_IDS) {
    providers[id] = sanitizeProviderConfig(
      base.providers[id],
      incomingProviders?.[id]
    );
  }
  return {
    ...base,
    mode: pickAllowed(patch.mode, ALLOWED_MODES, base.mode),
    defaultProvider: isAIProviderId(patch.defaultProvider) ? patch.defaultProvider : base.defaultProvider,
    providers,
    agentAssignments: mergeAgentAssignments(base.agentAssignments, patch.agentAssignments),
    routingRules: mergeRoutingRules(base.routingRules, patch.routingRules),
    allowFallback: typeof patch.allowFallback === "boolean" ? patch.allowFallback : base.allowFallback,
    sharingPolicy: pickAllowed(patch.sharingPolicy, ALLOWED_SHARING_POLICIES, base.sharingPolicy),
    requestTimeoutMs: Math.round(
      clampNumber(patch.requestTimeoutMs, 5e3, 18e4, base.requestTimeoutMs)
    ),
    comparisonWeights: mergeComparisonWeights(base.comparisonWeights, patch.comparisonWeights)
  };
}
var ProviderSettingsStore = class {
  constructor(filePath = defaultSettingsFilePath()) {
    this.filePath = filePath;
    this.settings = this.load();
  }
  load() {
    const defaults = defaultAISettings();
    let persisted = {};
    try {
      if (fs2.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs2.readFileSync(this.filePath, "utf-8"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          persisted = parsed;
        }
      }
    } catch {
      persisted = {};
    }
    return mergeSettings(defaults, persisted);
  }
  get() {
    return structuredClone(this.settings);
  }
  getProvider(id) {
    return { ...this.settings.providers[id] };
  }
  update(patch) {
    this.settings = mergeSettings(this.settings, patch);
    this.persist();
    return this.get();
  }
  updateProvider(id, patch) {
    this.settings.providers[id] = sanitizeProviderConfig(this.settings.providers[id], patch);
    this.persist();
    return { ...this.settings.providers[id] };
  }
  persist() {
    const dir = path2.dirname(this.filePath);
    const tempPath = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs2.mkdirSync(dir, { recursive: true });
      fs2.writeFileSync(tempPath, JSON.stringify(this.settings, null, 2), "utf-8");
      fs2.renameSync(tempPath, this.filePath);
    } catch {
      try {
        if (fs2.existsSync(tempPath)) fs2.unlinkSync(tempPath);
      } catch {
      }
    }
  }
};

// server/ai/usage/usageTracker.ts
import fs3 from "node:fs";
import path3 from "node:path";
function emptyProviderState() {
  return {
    calls: 0,
    successes: 0,
    failures: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    estimatedCostUsd: 0,
    totalLatencyMs: 0,
    lastLatencyMs: null,
    lastError: null,
    lastUsedAt: null,
    requestsToday: 0,
    costTodayUsd: 0,
    monthlyCostUsd: 0
  };
}
function todayKey() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
function monthKey() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
}
function roundUsd(value) {
  return Math.round(value * 1e6) / 1e6;
}
function defaultUsageFilePath() {
  return path3.resolve(process.cwd(), "data", "ai", "usage.json");
}
var UsageTracker = class {
  constructor(filePath = defaultUsageFilePath()) {
    this.filePath = filePath;
    this.state = this.load();
    this.rolloverWindows();
  }
  load() {
    try {
      if (fs3.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs3.readFileSync(this.filePath, "utf-8"));
        if (parsed && parsed.providers) return parsed;
      }
    } catch {
    }
    return { dateKey: todayKey(), monthKey: monthKey(), providers: {} };
  }
  resetProviders(reset) {
    for (const id of AI_PROVIDER_IDS) {
      const st = this.state.providers[id];
      if (st) reset(st);
    }
  }
  rolloverWindows() {
    let changed = false;
    if (this.state.dateKey !== todayKey()) {
      this.state.dateKey = todayKey();
      this.resetProviders((st) => {
        st.requestsToday = 0;
        st.costTodayUsd = 0;
      });
      changed = true;
    }
    if (this.state.monthKey !== monthKey()) {
      this.state.monthKey = monthKey();
      this.resetProviders((st) => {
        st.monthlyCostUsd = 0;
      });
      changed = true;
    }
    if (changed) this.persist();
  }
  providerState(id) {
    this.rolloverWindows();
    if (!this.state.providers[id]) this.state.providers[id] = emptyProviderState();
    return this.state.providers[id];
  }
  getStats(id) {
    const st = this.providerState(id);
    return {
      provider: id,
      calls: st.calls,
      successes: st.successes,
      failures: st.failures,
      totalInputTokens: st.totalInputTokens,
      totalOutputTokens: st.totalOutputTokens,
      estimatedCostUsd: roundUsd(st.estimatedCostUsd),
      avgLatencyMs: st.calls > 0 ? Math.round(st.totalLatencyMs / st.calls) : 0,
      lastLatencyMs: st.lastLatencyMs,
      lastError: st.lastError,
      lastUsedAt: st.lastUsedAt,
      requestsToday: st.requestsToday,
      costTodayUsd: roundUsd(st.costTodayUsd)
    };
  }
  checkLimits(config) {
    const st = this.providerState(config.id);
    if (config.maxRequestsPerDay > 0 && st.requestsToday >= config.maxRequestsPerDay) {
      return {
        allowed: false,
        reason: `Limite di\xE1rio de ${config.maxRequestsPerDay} chamadas atingido para ${config.label}.`
      };
    }
    if (config.monthlyBudgetUsd > 0 && st.monthlyCostUsd >= config.monthlyBudgetUsd) {
      return {
        allowed: false,
        reason: `Or\xE7amento mensal estimado de US$ ${config.monthlyBudgetUsd.toFixed(2)} atingido para ${config.label}.`
      };
    }
    return { allowed: true };
  }
  record(id, response) {
    const st = this.providerState(id);
    st.calls += 1;
    st.requestsToday += 1;
    st.lastLatencyMs = response.execution_time;
    st.totalLatencyMs += response.execution_time;
    st.lastUsedAt = response.timestamp;
    if (response.status === "success") {
      st.successes += 1;
    } else {
      st.failures += 1;
      st.lastError = response.error_message;
    }
    if (response.token_usage) {
      st.totalInputTokens += response.token_usage.input_tokens;
      st.totalOutputTokens += response.token_usage.output_tokens;
    }
    if (response.estimated_cost) {
      st.estimatedCostUsd += response.estimated_cost;
      st.costTodayUsd += response.estimated_cost;
      st.monthlyCostUsd += response.estimated_cost;
    }
    this.persist();
  }
  persist() {
    try {
      fs3.mkdirSync(path3.dirname(this.filePath), { recursive: true });
      fs3.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf-8");
    } catch {
    }
  }
};

// server/ai/shared/http.ts
var fetchTransport = async (options) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const res = await fetch(options.url, {
      method: options.method,
      headers: {
        ...options.body !== void 0 ? { "Content-Type": "application/json" } : {},
        ...options.headers
      },
      body: options.body !== void 0 ? JSON.stringify(options.body) : void 0,
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, text, json };
  } finally {
    clearTimeout(timer);
  }
};
function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function extractJson(text) {
  const direct = safeJsonParse(text);
  if (direct !== null) return direct;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const parsed = safeJsonParse(fenced[1].trim());
    if (parsed !== null) return parsed;
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return safeJsonParse(text.slice(start, end + 1));
  }
  return null;
}

// server/ai/providers/baseStrategy.ts
var TASK_INSTRUCTIONS = {
  generate_response: "Responda em portugu\xEAs do Brasil, de forma clara, objetiva e profissional.",
  analyze_data: [
    "Voc\xEA \xE9 um analista de dados s\xEAnior.",
    "Use exclusivamente os n\xFAmeros e colunas fornecidos no contexto.",
    "NUNCA invente valores, rankings ou conclus\xF5es que n\xE3o estejam nos dados.",
    "Explique limita\xE7\xF5es quando os dados n\xE3o forem suficientes."
  ].join(" "),
  generate_sql: [
    "Voc\xEA \xE9 um especialista em SQL.",
    "Gere apenas UMA consulta SELECT ou WITH ... SELECT, somente leitura.",
    "Use exclusivamente tabelas e colunas do schema fornecido.",
    "Nunca gere DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE ou m\xFAltiplos statements."
  ].join(" "),
  generate_python: [
    "Voc\xEA \xE9 um cientista de dados especialista em Python, Pandas, NumPy e SciPy.",
    "Escreva c\xF3digo seguro para um sandbox isolado, sem rede, sem acesso a arquivos e sem imports perigosos.",
    "Use apenas nomes reais de colunas presentes nos metadados."
  ].join(" "),
  interpret_results: [
    "Voc\xEA \xE9 um analista s\xEAnior interpretando resultados estat\xEDsticos.",
    "Diferencie correla\xE7\xE3o de causalidade e s\xF3 afirme o que os resultados sustentarem."
  ].join(" ")
};
function statusFromKind(kind) {
  switch (kind) {
    case "auth":
      return "auth_error";
    case "rate_limit":
      return "rate_limited";
    case "timeout":
      return "timeout";
    case "unavailable":
      return "unavailable";
    case "blocked":
      return "blocked";
    default:
      return "error";
  }
}
function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}
var BaseAIProviderStrategy = class {
  constructor(runtime) {
    this.runtime = runtime;
  }
  generateResponse(request) {
    return this.run(request, "generate_response");
  }
  analyzeData(request) {
    return this.run(request, "analyze_data");
  }
  generateSQL(request) {
    return this.run(request, "generate_sql");
  }
  generatePython(request) {
    return this.run(request, "generate_python");
  }
  interpretResults(request) {
    return this.run(request, "interpret_results");
  }
  estimateCost(usage) {
    if (!usage) return null;
    const inputCost = usage.input_tokens / 1e6 * this.runtime.inputCostPerMillion;
    const outputCost = usage.output_tokens / 1e6 * this.runtime.outputCostPerMillion;
    return round6(inputCost + outputCost);
  }
  formatPromptWithHistory(request, prompt) {
    const history = request.messages.map(
      (m) => `${m.role === "user" ? "Usu\xE1rio" : m.role === "assistant" ? "Assistente" : "Sistema"}: ${m.content}`
    ).join("\n");
    return [history, prompt].filter(Boolean).join("\n\n");
  }
  buildConnectedStatus(start, message) {
    return {
      provider: this.id,
      status: "connected",
      checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
      latencyMs: Math.round(performance.now() - start),
      model: this.runtime.model,
      message
    };
  }
  buildFailedConnectionStatus(err, start) {
    const status = err.kind === "auth" ? "auth_error" : err.kind === "rate_limit" ? "limit_reached" : "unavailable";
    return {
      provider: this.id,
      status,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
      latencyMs: Math.round(performance.now() - start),
      model: this.runtime.model,
      message: err.message
    };
  }
  buildSystemInstruction(request) {
    const parts = [
      request.systemInstruction,
      TASK_INSTRUCTIONS[request.task],
      request.jsonSchema ? `Responda SOMENTE com um objeto JSON v\xE1lido (sem markdown) que satisfa\xE7a este JSON Schema:
${JSON.stringify(request.jsonSchema)}` : ""
    ];
    return parts.filter(Boolean).join("\n\n");
  }
  async run(request, task) {
    const start = performance.now();
    const normalizedRequest = { ...request, task };
    try {
      const completion = await this.complete({
        request: normalizedRequest,
        systemInstruction: this.buildSystemInstruction(normalizedRequest),
        prompt: request.prompt
      });
      return {
        provider: this.id,
        model: completion.model || this.runtime.model,
        response_text: completion.text,
        status: "success",
        execution_time: Math.round(performance.now() - start),
        token_usage: completion.usage ?? null,
        estimated_cost: this.estimateCost(completion.usage),
        tool_calls: completion.toolCalls ?? [],
        error_message: null,
        task,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
    } catch (err) {
      const normalized = normalizeUnknownError(this.id, err);
      return {
        provider: this.id,
        model: this.runtime.model,
        response_text: "",
        status: statusFromKind(normalized.kind),
        execution_time: Math.round(performance.now() - start),
        token_usage: null,
        estimated_cost: null,
        tool_calls: [],
        error_message: normalized.message,
        task,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
  }
};

// server/ai/providers/shared/providerHelpers.ts
var CONNECTION_CHECK_MAX_TIMEOUT_MS = 15e3;
var FULL_CAPABILITIES = [
  "text",
  "json",
  "analysis",
  "sql",
  "python",
  "interpretation",
  "report",
  "reasoning",
  "tools",
  "vision",
  "long_context"
];
function joinProviderUrl(baseUrl, path15) {
  return `${baseUrl.replace(/\/$/, "")}${path15}`;
}
function normalizeTokenUsage(input, output, total) {
  const inputTokens = Number(input ?? 0);
  const outputTokens = Number(output ?? 0);
  const totalTokens = Number(total ?? inputTokens + outputTokens);
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens || inputTokens + outputTokens
  };
}
function assertJsonHttpResponse(provider, res) {
  if (!res.ok) throw mapHttpError(provider, res.status, res.text);
  if (res.json === null) {
    throw new AIProviderError({
      provider,
      kind: "invalid_response",
      message: `HTTP ${res.status}: ${(res.text || "resposta vazia").slice(0, 300)}`
    });
  }
  return res.json;
}
function assertNonEmptyText(provider, text, message) {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new AIProviderError({
      provider,
      kind: "invalid_response",
      message
    });
  }
  return trimmed;
}
async function runConnectionProbe(params) {
  const start = performance.now();
  try {
    const res = await params.transport({
      method: "GET",
      url: params.url,
      headers: params.headers,
      timeoutMs: Math.min(params.timeoutMs, CONNECTION_CHECK_MAX_TIMEOUT_MS)
    });
    if (!res.ok) throw mapHttpError(params.provider, res.status, res.text);
    return params.onSuccess(start, params.successMessage);
  } catch (err) {
    return params.onError(normalizeUnknownError(params.provider, err), start);
  }
}

// server/ai/providers/claudeStrategy.ts
var ANTHROPIC_VERSION = "2023-06-01";
var ClaudeStrategy = class extends BaseAIProviderStrategy {
  constructor(runtime, transport = fetchTransport) {
    super(runtime);
    this.transport = transport;
    this.id = "claude";
    this.label = "Claude (Anthropic)";
  }
  getCapabilities() {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [...FULL_CAPABILITIES],
      supportsJsonMode: true,
      supportsToolCalling: true,
      maxContextTokens: 2e5,
      modalities: ["text", "image", "file"],
      notes: "Integra\xE7\xE3o via Messages API da Anthropic (JSON solicitado por instru\xE7\xE3o)."
    };
  }
  headers() {
    return {
      "x-api-key": this.runtime.apiKey,
      "anthropic-version": ANTHROPIC_VERSION
    };
  }
  async complete(params) {
    const userContent = this.formatPromptWithHistory(params.request, params.prompt);
    const res = await this.transport({
      method: "POST",
      url: joinProviderUrl(this.runtime.baseUrl, "/v1/messages"),
      headers: this.headers(),
      timeoutMs: this.runtime.timeoutMs,
      body: {
        model: this.runtime.model,
        max_tokens: params.request.maxOutputTokens ?? 4096,
        system: params.systemInstruction || void 0,
        temperature: params.request.temperature,
        messages: [{ role: "user", content: userContent }]
      }
    });
    const parsed = assertJsonHttpResponse(this.id, res);
    const rawText = (parsed.content ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("\n");
    const text = assertNonEmptyText(
      this.id,
      rawText,
      "O Claude retornou uma resposta vazia."
    );
    const usage = parsed.usage ? normalizeTokenUsage(parsed.usage.input_tokens, parsed.usage.output_tokens) : null;
    const toolCalls = (parsed.content ?? []).filter((block) => block.type === "tool_use").map((block) => ({
      id: block.id,
      name: block.name ?? "tool",
      arguments: block.input && typeof block.input === "object" ? block.input : {}
    }));
    return { text, model: parsed.model || this.runtime.model, usage, toolCalls };
  }
  async checkConnection() {
    return runConnectionProbe({
      provider: this.id,
      transport: this.transport,
      url: joinProviderUrl(this.runtime.baseUrl, "/v1/models"),
      headers: this.headers(),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: "Conex\xE3o validada diretamente com a API da Anthropic.",
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start)
    });
  }
};

// server/ai/providers/shared/openAiCompatible.ts
var OpenAICompatibleStrategy = class extends BaseAIProviderStrategy {
  constructor(runtime, transport) {
    super(runtime);
    this.transport = transport;
  }
  chatUrl() {
    return joinProviderUrl(this.runtime.baseUrl, "/chat/completions");
  }
  modelsUrl() {
    return joinProviderUrl(this.runtime.baseUrl, "/models");
  }
  authHeaders() {
    return { Authorization: `Bearer ${this.runtime.apiKey}` };
  }
  async complete(params) {
    const messages = [];
    if (params.systemInstruction) {
      messages.push({ role: "system", content: params.systemInstruction });
    }
    for (const msg of params.request.messages) {
      messages.push({ role: msg.role, content: msg.content });
    }
    messages.push({ role: "user", content: params.prompt });
    const res = await this.transport({
      method: "POST",
      url: this.chatUrl(),
      headers: this.authHeaders(),
      timeoutMs: this.runtime.timeoutMs,
      body: {
        model: this.runtime.model,
        messages,
        temperature: params.request.temperature,
        max_tokens: params.request.maxOutputTokens,
        response_format: params.request.jsonSchema ? { type: "json_object" } : void 0
      }
    });
    const parsed = assertJsonHttpResponse(this.id, res);
    const choice = parsed.choices?.[0]?.message;
    const text = assertNonEmptyText(
      this.id,
      choice?.content ?? "",
      `O provedor ${this.id} retornou uma resposta vazia.`
    );
    const usage = parsed.usage ? normalizeTokenUsage(
      parsed.usage.prompt_tokens,
      parsed.usage.completion_tokens,
      parsed.usage.total_tokens
    ) : null;
    const toolCalls = (choice?.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name ?? "tool",
      arguments: this.parseArguments(call.function?.arguments)
    }));
    return { text, model: parsed.model || this.runtime.model, usage, toolCalls };
  }
  parseArguments(raw) {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return { raw };
    }
  }
  async checkConnection() {
    return runConnectionProbe({
      provider: this.id,
      transport: this.transport,
      url: this.modelsUrl(),
      headers: this.authHeaders(),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: "Conex\xE3o validada diretamente com a API do provedor.",
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start)
    });
  }
};

// server/ai/providers/deepseekStrategy.ts
var DeepSeekStrategy = class extends OpenAICompatibleStrategy {
  constructor(runtime, transport = fetchTransport) {
    super(runtime, transport);
    this.id = "deepseek";
    this.label = "DeepSeek";
  }
  getCapabilities() {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [
        "text",
        "json",
        "analysis",
        "sql",
        "python",
        "interpretation",
        "reasoning"
      ],
      supportsJsonMode: true,
      supportsToolCalling: false,
      maxContextTokens: 64e3,
      modalities: ["text"],
      notes: "API compat\xEDvel com Chat Completions; sem envio de ferramentas nesta integra\xE7\xE3o."
    };
  }
};

// server/ai/providers/geminiStrategy.ts
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
var cachedClient2 = null;
function getClient(apiKey) {
  if (!cachedClient2 || cachedClient2.apiKey !== apiKey) {
    cachedClient2 = {
      apiKey,
      client: new GoogleGenAI2({
        apiKey,
        httpOptions: { headers: { "User-Agent": "data-ai-agent" } }
      })
    };
  }
  return cachedClient2.client;
}
function extractUsage(raw) {
  const record = raw;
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
var defaultGeminiTransport = async (params) => {
  const ai = getClient(params.apiKey);
  const interaction = await ai.interactions.create({
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    store: false,
    ...params.schema ? {
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: params.schema
      }
    } : {}
  });
  const record = interaction;
  return {
    text: record.output_text?.trim() || "",
    model: record.model,
    usage: extractUsage(interaction)
  };
};
var GeminiStrategy = class extends BaseAIProviderStrategy {
  constructor(runtime, transport = defaultGeminiTransport, httpTransport = fetchTransport) {
    super(runtime);
    this.transport = transport;
    this.httpTransport = httpTransport;
    this.id = "gemini";
    this.label = "Google Gemini";
  }
  getCapabilities() {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [...FULL_CAPABILITIES],
      supportsJsonMode: true,
      supportsToolCalling: true,
      maxContextTokens: 1e6,
      modalities: ["text", "image", "audio", "file"],
      notes: "Integra\xE7\xE3o via SDK oficial @google/genai (interactions API)."
    };
  }
  async complete(params) {
    const input = this.formatPromptWithHistory(params.request, params.prompt);
    const result = await this.transport({
      apiKey: this.runtime.apiKey,
      model: this.runtime.model,
      input,
      systemInstruction: params.systemInstruction || void 0,
      schema: params.request.jsonSchema
    });
    const text = assertNonEmptyText(this.id, result.text, "Resposta vazia do Gemini.");
    return {
      text,
      model: result.model || this.runtime.model,
      usage: result.usage ?? null
    };
  }
  async checkConnection() {
    return runConnectionProbe({
      provider: this.id,
      transport: this.httpTransport,
      url: joinProviderUrl(
        this.runtime.baseUrl,
        `/models?key=${encodeURIComponent(this.runtime.apiKey)}`
      ),
      timeoutMs: this.runtime.timeoutMs,
      successMessage: "Conex\xE3o validada diretamente com a API do Google Gemini.",
      onSuccess: (start, message) => this.buildConnectedStatus(start, message),
      onError: (err, start) => this.buildFailedConnectionStatus(err, start)
    });
  }
};

// server/ai/providers/openaiStrategy.ts
var OpenAIStrategy = class extends OpenAICompatibleStrategy {
  constructor(runtime, transport = fetchTransport) {
    super(runtime, transport);
    this.id = "openai";
    this.label = "ChatGPT (OpenAI)";
  }
  getCapabilities() {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [
        "text",
        "json",
        "analysis",
        "sql",
        "python",
        "interpretation",
        "report",
        "reasoning",
        "tools",
        "vision"
      ],
      supportsJsonMode: true,
      supportsToolCalling: true,
      maxContextTokens: 128e3,
      modalities: ["text", "image", "file"],
      notes: "Integra\xE7\xE3o via API Chat Completions da OpenAI."
    };
  }
};

// server/ai/registry/providerRegistry.ts
var ProviderRegistry = class {
  constructor() {
    this.creators = /* @__PURE__ */ new Map();
  }
  register(id, creator) {
    this.creators.set(id, creator);
    return this;
  }
  has(id) {
    return this.creators.has(id);
  }
  list() {
    return [...this.creators.keys()];
  }
  create(id, runtime) {
    const creator = this.creators.get(id);
    if (!creator) {
      throw new AIProviderError({
        provider: id,
        kind: "unavailable",
        message: `Provedor de IA n\xE3o registrado: ${id}.`
      });
    }
    return creator(runtime);
  }
};
function createDefaultProviderRegistry() {
  return new ProviderRegistry().register("gemini", (runtime) => new GeminiStrategy(runtime)).register("claude", (runtime) => new ClaudeStrategy(runtime)).register("deepseek", (runtime) => new DeepSeekStrategy(runtime)).register("openai", (runtime) => new OpenAIStrategy(runtime));
}

// server/ai/schemas/aiRequest.ts
var MAX_PROMPT_CHARS = 6e4;
function normalizeAIRequest(input) {
  const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
  if (!prompt) throw new Error('O campo "prompt" \xE9 obrigat\xF3rio.');
  if (prompt.length > MAX_PROMPT_CHARS) {
    throw new Error(`O prompt excede o limite de ${MAX_PROMPT_CHARS} caracteres.`);
  }
  return {
    task: input.task ?? "generate_response",
    category: input.category ?? "general_question",
    prompt,
    systemInstruction: input.systemInstruction?.trim() || void 0,
    messages: Array.isArray(input.messages) ? input.messages.slice(-20) : [],
    jsonSchema: input.jsonSchema,
    temperature: input.temperature,
    maxOutputTokens: input.maxOutputTokens,
    provider: input.provider,
    providers: Array.isArray(input.providers) ? input.providers : [],
    mode: input.mode,
    agentRole: input.agentRole,
    allowExternalSharing: input.allowExternalSharing === true,
    metadata: input.metadata ?? {}
  };
}

// server/ai/service/aiService.ts
var STATUS_TO_HTTP = {
  success: 200,
  error: 502,
  timeout: 504,
  auth_error: 403,
  rate_limited: 429,
  unavailable: 503,
  blocked: 403
};
var STATUS_TO_KIND = {
  success: "unknown",
  error: "unknown",
  timeout: "timeout",
  auth_error: "auth",
  rate_limited: "rate_limit",
  unavailable: "unavailable",
  blocked: "blocked"
};
var ERROR_KIND_TO_STATUS = {
  auth: "auth_error",
  rate_limit: "rate_limited",
  timeout: "timeout",
  blocked: "blocked"
};
function failureResponse(params) {
  return {
    provider: params.provider,
    model: params.model,
    response_text: "",
    status: params.status,
    execution_time: 0,
    token_usage: null,
    estimated_cost: null,
    tool_calls: [],
    error_message: params.message,
    task: params.task,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
function normalizeLabel(label) {
  return label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9% ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
}
function parseNumberToken(raw) {
  let s = raw.trim().replace(/^R\$\s*/i, "").replace(/%$/, "").replace(/\s/g, "");
  if (!s) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = s.split(",");
    s = parts.length === 2 && parts[1].length !== 3 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (hasDot) {
    const parts = s.split(".");
    if (parts.length > 2) s = s.replace(/\./g, "");
    else if (parts[1]?.length === 3) s = s.replace(".", "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function extractLabeledNumbers(text) {
  const result = {};
  const re = /([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 _%/ºª.-]{2,48})\s*[:=]\s*(?:R\$\s*)?(-?\d[\d.,]*\d|-?\d)/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const label = normalizeLabel(match[1]);
    const value = parseNumberToken(match[2]);
    if (!label || value === null) continue;
    if (!(label in result)) result[label] = value;
  }
  return result;
}
function evaluateQuality(response, weights) {
  const text = response.response_text ?? "";
  const words = text.split(/\s+/).filter(Boolean).length;
  const hasContent = response.status === "success" && text.trim().length > 0;
  const hasNumbers = /\d/.test(text);
  const hasStructure = /(^|\n)\s*([-*•]|\d+[.)]|#{1,4}\s|\|)/.test(text);
  const lengthScore = Math.min(1, words / 150);
  const latencyScore = Math.max(0, 1 - response.execution_time / 2e4);
  const criteria = {
    hasContent,
    hasNumbers,
    hasStructure,
    lengthScore: round(lengthScore),
    latencyScore: round(latencyScore)
  };
  const total = weights.content + weights.numbers + weights.structure + weights.length + weights.latency;
  const raw = (hasContent ? weights.content : 0) + (hasNumbers ? weights.numbers : 0) + (hasStructure ? weights.structure : 0) + lengthScore * weights.length + latencyScore * weights.latency;
  return { criteria, score: total > 0 ? Math.round(raw / total * 100) : 0 };
}
function buildComparison(prompt, entries, weights) {
  void weights;
  const perProvider = entries.map((entry) => ({
    provider: entry.provider,
    numbers: extractLabeledNumbers(entry.response.response_text),
    text: entry.response.response_text,
    status: entry.response.status
  }));
  const keys = /* @__PURE__ */ new Set();
  for (const item of perProvider) for (const key of Object.keys(item.numbers)) keys.add(key);
  const numericDivergences = [];
  for (const key of keys) {
    const values = {};
    for (const item of perProvider) {
      if (key in item.numbers) values[item.provider] = item.numbers[key];
    }
    if (Object.keys(values).length < 2) continue;
    const nums = Object.values(values);
    const max = Math.max(...nums);
    const min = Math.min(...nums);
    const reference = Math.max(Math.abs(max), Math.abs(min), 1);
    const spreadPercent = round((max - min) / reference * 100, 1);
    numericDivergences.push({
      metric: key,
      values,
      spreadPercent,
      divergent: spreadPercent > 10
    });
  }
  const numberCounts = {};
  for (const item of perProvider) {
    numberCounts[item.provider] = Object.keys(item.numbers).length;
  }
  const counts = Object.values(numberCounts);
  if (counts.length >= 2) {
    const max = Math.max(...counts);
    const min = Math.min(...counts);
    numericDivergences.push({
      metric: "quantidade de m\xE9tricas num\xE9ricas identificadas",
      values: numberCounts,
      spreadPercent: max > 0 ? round((max - min) / max * 100, 1) : 0,
      divergent: max > 0 && max - min >= Math.max(2, max * 0.5)
    });
  }
  numericDivergences.sort((a, b) => Number(b.divergent) - Number(a.divergent) || b.spreadPercent - a.spreadPercent);
  const conceptualNotes = [];
  const successful = perProvider.filter((item) => item.status === "success");
  const failed = perProvider.filter((item) => item.status !== "success");
  if (failed.length > 0) {
    conceptualNotes.push(
      `Provedores sem resposta v\xE1lida: ${failed.map((f) => f.provider).join(", ")}.`
    );
  }
  const withNumbers = successful.filter((item) => Object.keys(item.numbers).length > 0);
  const withoutNumbers = successful.filter((item) => Object.keys(item.numbers).length === 0);
  if (withNumbers.length > 0 && withoutNumbers.length > 0) {
    conceptualNotes.push(
      `Respostas com n\xFAmeros (${withNumbers.map((i) => i.provider).join(", ")}) diferem das sem n\xFAmeros (${withoutNumbers.map((i) => i.provider).join(", ")}).`
    );
  }
  const lengths = successful.map((item) => item.text.length);
  if (lengths.length >= 2) {
    const max = Math.max(...lengths);
    const min = Math.max(1, Math.min(...lengths));
    if (max / min >= 3) {
      conceptualNotes.push(
        "As respostas diferem bastante em extens\xE3o; verifique se a mais curta omitiu contexto relevante."
      );
    }
  }
  const caveat = successful.filter(
    (item) => /(nao ha|não há|nao foi possivel|não foi possível|sem dados suficientes|limitad)/i.test(item.text)
  );
  if (caveat.length > 0 && caveat.length < successful.length) {
    conceptualNotes.push(
      `Somente ${caveat.map((i) => i.provider).join(", ")} declarou limita\xE7\xE3o dos dados; os demais responderam de forma assertiva.`
    );
  }
  conceptualNotes.push(
    "Nenhuma resposta \xE9 considerada correta apenas por vir de um provedor espec\xEDfico. Valide os n\xFAmeros na fonte de dados."
  );
  return {
    prompt,
    entries,
    numericDivergences,
    conceptualNotes,
    generatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
var AIService = class {
  constructor(factory, router, fallback, usage, settingsStore) {
    this.factory = factory;
    this.router = router;
    this.fallback = fallback;
    this.usage = usage;
    this.settingsStore = settingsStore;
    this.connectionStatuses = /* @__PURE__ */ new Map();
  }
  listProviders() {
    return AI_PROVIDER_IDS.map((id) => {
      const config = this.settingsStore.getProvider(id);
      const hasApiKey = this.factory.hasApiKey(id);
      let capabilities;
      try {
        capabilities = this.factory.describe(id);
      } catch {
        capabilities = {
          provider: id,
          models: [config.model],
          capabilities: ["text"],
          supportsJsonMode: false,
          supportsToolCalling: false,
          maxContextTokens: null,
          modalities: ["text"]
        };
      }
      const connection = this.connectionStatuses.get(id) ?? {
        provider: id,
        status: hasApiKey ? "unknown" : "not_configured",
        checkedAt: null,
        latencyMs: null,
        model: config.model
      };
      return {
        ...config,
        hasApiKey,
        configured: hasApiKey,
        capabilities,
        connection,
        usage: this.usage.getStats(id)
      };
    });
  }
  getConfig() {
    return this.settingsStore.get();
  }
  updateConfig(patch) {
    return this.settingsStore.update(patch);
  }
  updateProvider(id, patch) {
    return this.settingsStore.updateProvider(id, patch);
  }
  mapByProvider(fn) {
    const result = {};
    for (const id of AI_PROVIDER_IDS) result[id] = fn(id);
    return result;
  }
  setConnectionStatus(id, model, status, message) {
    const record = {
      provider: id,
      status,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
      latencyMs: null,
      model,
      message
    };
    this.connectionStatuses.set(id, record);
    return record;
  }
  getUsage() {
    return this.mapByProvider((id) => this.usage.getStats(id));
  }
  getCapabilities() {
    return this.mapByProvider((id) => this.factory.describe(id));
  }
  async testProvider(id) {
    const config = this.settingsStore.getProvider(id);
    if (!this.factory.hasApiKey(id)) {
      return this.setConnectionStatus(
        id,
        config.model,
        "not_configured",
        `Defina ${config.apiKeyEnv} no ambiente do servidor.`
      );
    }
    if (!config.enabled) {
      return this.setConnectionStatus(
        id,
        config.model,
        "unavailable",
        "Provedor desativado nas configura\xE7\xF5es."
      );
    }
    const limit = this.usage.checkLimits(config);
    if (!limit.allowed) {
      return this.setConnectionStatus(id, config.model, "limit_reached", limit.reason);
    }
    const strategy = this.factory.create(id);
    const status = await strategy.checkConnection();
    this.connectionStatuses.set(id, status);
    return status;
  }
  isPrivacyBlocked(request, settings) {
    if (settings.sharingPolicy === "allowed") return false;
    return !(settings.sharingPolicy === "ask" && request.allowExternalSharing);
  }
  async runProvider(id, request) {
    const settings = this.settingsStore.get();
    const config = settings.providers[id];
    if (!config.enabled) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: "blocked",
        message: `${config.label} est\xE1 desativado nas configura\xE7\xF5es de IA.`,
        task: request.task
      });
    }
    if (!this.factory.hasApiKey(id)) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: "unavailable",
        message: `${config.label} n\xE3o est\xE1 configurado (${config.apiKeyEnv} ausente).`,
        task: request.task
      });
    }
    const limit = this.usage.checkLimits(config);
    if (!limit.allowed) {
      return failureResponse({
        provider: id,
        model: config.model,
        status: "rate_limited",
        message: limit.reason ?? "Limite de uso atingido.",
        task: request.task
      });
    }
    let response;
    try {
      const strategy = this.factory.create(id);
      const context = new AIContext(strategy);
      switch (request.task) {
        case "analyze_data":
          response = await context.analyzeData(request);
          break;
        case "generate_sql":
          response = await context.generateSQL(request);
          break;
        case "generate_python":
          response = await context.generatePython(request);
          break;
        case "interpret_results":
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
        status: ERROR_KIND_TO_STATUS[normalized.kind] ?? "unavailable",
        message: normalized.message,
        task: request.task
      });
    }
    this.usage.record(id, response);
    return response;
  }
  async execute(input) {
    const request = normalizeAIRequest(input);
    const settings = this.settingsStore.get();
    const mode = request.mode ?? settings.mode;
    if (mode === "compare") {
      const comparison = await this.compare({
        prompt: request.prompt,
        providers: request.providers.length > 0 ? request.providers : AI_PROVIDER_IDS.filter((id) => this.factory.isConfigured(id)),
        systemInstruction: request.systemInstruction,
        jsonSchema: request.jsonSchema,
        temperature: request.temperature,
        maxOutputTokens: request.maxOutputTokens,
        allowExternalSharing: request.allowExternalSharing
      });
      return {
        mode: "manual",
        responses: comparison.entries.map((entry) => entry.response)
      };
    }
    if (this.isPrivacyBlocked(request, settings)) {
      const provider = request.provider ?? settings.defaultProvider;
      return {
        mode: mode === "auto" ? "auto" : "manual",
        responses: [
          failureResponse({
            provider,
            model: settings.providers[provider].model,
            status: "blocked",
            message: "O envio de dados para provedores externos de IA est\xE1 bloqueado pela pol\xEDtica de privacidade. Autorize explicitamente a opera\xE7\xE3o ou ajuste a pol\xEDtica em Configura\xE7\xE3o de IA.",
            task: request.task
          })
        ]
      };
    }
    if (mode === "manual") {
      const provider = request.provider ?? settings.defaultProvider;
      const response2 = await this.fallback.run({
        primary: provider,
        candidates: [provider],
        allowFallback: false,
        mode: "manual",
        run: (id) => this.runProvider(id, request)
      });
      return { mode: "manual", responses: [response2] };
    }
    const decision = this.router.select(request);
    const candidates = decision.candidates.map((candidate) => candidate.provider);
    const response = await this.fallback.run({
      primary: decision.provider,
      candidates,
      allowFallback: settings.allowFallback,
      mode: "auto",
      run: (id) => this.runProvider(id, request)
    });
    return {
      mode: "auto",
      routing: {
        provider: decision.provider,
        score: decision.score,
        reasons: decision.reasons,
        candidates: decision.candidates
      },
      responses: [response]
    };
  }
  async compare(input) {
    const settings = this.settingsStore.get();
    const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
    if (!prompt) throw new Error('O campo "prompt" \xE9 obrigat\xF3rio para compara\xE7\xE3o.');
    const selected = [...new Set(input.providers)].filter(isAIProviderId);
    const providers = selected.length > 0 ? selected : AI_PROVIDER_IDS.filter((id) => this.factory.isConfigured(id));
    if (providers.length === 0) {
      throw new AIProviderError({
        kind: "unavailable",
        statusCode: 503,
        message: "Nenhum provedor de IA configurado para compara\xE7\xE3o."
      });
    }
    if (providers.length > 4) {
      throw new Error("Selecione no m\xE1ximo quatro provedores para comparar.");
    }
    const entries = [];
    for (const provider of providers) {
      if (this.isPrivacyBlocked(
        normalizeAIRequest({
          prompt,
          provider,
          allowExternalSharing: input.allowExternalSharing
        }),
        settings
      )) {
        entries.push({
          provider,
          response: failureResponse({
            provider,
            model: settings.providers[provider].model,
            status: "blocked",
            message: "Envio de dados bloqueado pela pol\xEDtica de privacidade. Autorize explicitamente a compara\xE7\xE3o.",
            task: "generate_response"
          }),
          quality: {
            hasContent: false,
            hasNumbers: false,
            hasStructure: false,
            lengthScore: 0,
            latencyScore: 0
          },
          qualityScore: 0
        });
        continue;
      }
      const request = normalizeAIRequest({
        prompt,
        provider,
        mode: "manual",
        systemInstruction: input.systemInstruction,
        jsonSchema: input.jsonSchema,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        allowExternalSharing: input.allowExternalSharing
      });
      const response = await this.runProvider(provider, request);
      const quality = evaluateQuality(response, settings.comparisonWeights);
      entries.push({ provider, response, quality: quality.criteria, qualityScore: quality.score });
    }
    return buildComparison(prompt, entries, settings.comparisonWeights);
  }
  getRoutingPreview(request) {
    return this.router.select(normalizeAIRequest(request));
  }
};
var singleton = null;
function createDefaultAIService() {
  const settingsStore = new ProviderSettingsStore();
  const usageTracker = new UsageTracker();
  const registry = createDefaultProviderRegistry();
  const factory = new AIProviderFactory(registry, settingsStore, usageTracker);
  const router = new IntelligentRouter(factory, settingsStore, usageTracker);
  const fallback = new FallbackManager();
  return new AIService(factory, router, fallback, usageTracker, settingsStore);
}
function getAIService() {
  if (!singleton) singleton = createDefaultAIService();
  return singleton;
}
async function generateJsonWithAI(params) {
  const service = getAIService();
  const result = await service.execute({
    task: params.task ?? "generate_response",
    category: params.category ?? "general_question",
    agentRole: params.agentRole,
    systemInstruction: params.systemInstruction,
    prompt: params.prompt,
    jsonSchema: params.schema,
    provider: params.provider,
    mode: params.mode,
    allowExternalSharing: params.allowExternalSharing
  });
  const response = result.responses.find((item) => item.status === "success") ?? result.responses[0];
  if (!response || response.status !== "success") {
    throw new AIProviderError({
      provider: response?.provider,
      kind: response ? STATUS_TO_KIND[response.status] : "unknown",
      statusCode: response ? STATUS_TO_HTTP[response.status] : 502,
      message: response?.error_message || "Nenhum provedor de IA conseguiu responder."
    });
  }
  const data = extractJson(response.response_text);
  if (data === null) {
    throw new AIProviderError({
      provider: response.provider,
      kind: "invalid_response",
      statusCode: 502,
      message: "O provedor de IA n\xE3o retornou um JSON v\xE1lido."
    });
  }
  return { data, provider: response.provider, model: response.model, response };
}

// server/semantic/confidenceSeal.ts
var LEVEL_LABEL = {
  verified: "Verificada",
  verified_with_caveats: "Verificada com ressalvas",
  unverified: "N\xE3o verificada"
};
var LEVEL_ORDER = {
  verified: 0,
  verified_with_caveats: 1,
  unverified: 2
};
function computeConfidenceSeal(facts) {
  const reasons = [];
  let level = "verified";
  const raise = (next) => {
    if (LEVEL_ORDER[next] > LEVEL_ORDER[level]) level = next;
  };
  const errorCount = facts.errorCount ?? 0;
  if (errorCount > 0) {
    raise("unverified");
    reasons.push(`${errorCount} etapa(s) do fluxo falharam.`);
  }
  if (facts.analystApproved === false) {
    raise("unverified");
    reasons.push("O Agente Analista n\xE3o aprovou o resultado.");
  } else if (facts.analystApproved === true) {
    reasons.push("O Agente Analista aprovou o resultado.");
  } else {
    raise("unverified");
    reasons.push("N\xE3o houve auditoria do Agente Analista para esta resposta.");
  }
  if (facts.analystNeedsRetry) {
    raise("unverified");
    reasons.push("O Agente Analista solicitou reexecu\xE7\xE3o.");
  }
  if (typeof facts.rowsUsed === "number") {
    if (facts.rowsUsed > 0) {
      reasons.push(`${facts.rowsUsed} linha(s) de dados reais usadas na resposta.`);
    } else {
      raise("unverified");
      reasons.push("Nenhuma linha de dados real foi usada.");
    }
  } else {
    raise("verified_with_caveats");
    reasons.push("Quantidade de linhas usadas n\xE3o informada.");
  }
  const issues = facts.analystIssuesCount ?? 0;
  if (issues > 0) {
    raise("verified_with_caveats");
    reasons.push(`O Auditor apontou ${issues} ressalva(s).`);
  }
  if ((facts.retryCount ?? 0) > 0) {
    raise("verified_with_caveats");
    reasons.push(`Houve ${facts.retryCount} reexecu\xE7\xE3o(\xF5es) durante a an\xE1lise.`);
  }
  for (const metric of facts.officialMetricsUsed ?? []) {
    reasons.push(`M\xE9trica oficial do gloss\xE1rio usada: ${metric.name} (v${metric.version}).`);
  }
  if ((facts.correctionExamplesUsed ?? 0) > 0) {
    reasons.push(`${facts.correctionExamplesUsed} exemplo(s) de corre\xE7\xF5es aprovadas recuperados.`);
  }
  for (const caveat of facts.caveats ?? []) {
    raise("verified_with_caveats");
    reasons.push(caveat);
  }
  return {
    level,
    label: LEVEL_LABEL[level],
    reasons,
    facts,
    computedBy: "deterministic_rules"
  };
}

// server/pythonEnv.ts
function getSanitizedPythonEnv() {
  return {
    PATH: process.env.PATH || "/usr/bin:/bin",
    HOME: process.env.HOME || "/tmp",
    TMPDIR: process.env.TMPDIR || "/tmp",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONNOUSERSITE: "1",
    OPENBLAS_NUM_THREADS: "1",
    OMP_NUM_THREADS: "1",
    MKL_NUM_THREADS: "1",
    NUMEXPR_NUM_THREADS: "1",
    LC_ALL: "C.UTF-8",
    LANG: "C.UTF-8"
  };
}
function parsePythonStderr(stderr, fallback) {
  if (!stderr) return fallback;
  const trimmed = stderr.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed?.error) return String(parsed.error);
  } catch {
    return trimmed.slice(0, 300) || fallback;
  }
  return fallback;
}

// server/orchestrator.ts
var ORCHESTRATOR_MODEL = "multi-ia";
var MAX_SQL_ATTEMPTS = 2;
var MAX_ORCHESTRATOR_RETRIES = 1;
var ALLOWED_PYTHON_TOOLS = /* @__PURE__ */ new Set([
  "get_dataset_metadata",
  "get_descriptive_statistics",
  "aggregate_data",
  "analyze_time_series",
  "detect_data_quality_issues",
  "filter_and_preview_rows",
  "compute_correlations",
  "statistical_suite"
]);
function isRetryable(err) {
  if (err?.retryable === true) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded)\b/i.test(msg);
}
async function callJsonGemini(params) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await generateJsonWithAI({
        agentRole: params.agentRole,
        category: params.category,
        task: params.task,
        provider: params.provider,
        mode: params.provider ? "manual" : "auto",
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        schema: params.schema
      });
      return { data: result.data, provider: result.provider, model: result.model };
    } catch (err) {
      lastErr = err;
      if (attempt < 2 && isRetryable(err)) {
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}
function runPythonJson(scriptPath, cliArgs, stdinPayload, timeoutMs = 45e3) {
  return new Promise((resolve) => {
    const child = execFile2(
      "python3",
      [scriptPath, ...cliArgs],
      { timeout: timeoutMs, maxBuffer: 15 * 1024 * 1024, env: getSanitizedPythonEnv() },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            error: parsePythonStderr(stderr, "Falha ao executar processo Python.")
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          if (!parsed.ok) {
            resolve({ ok: false, error: String(parsed.error || "Erro retornado pelo script Python.") });
            return;
          }
          resolve({ ok: true, data: parsed });
        } catch {
          resolve({ ok: false, error: "Resposta inv\xE1lida do processo Python." });
        }
      }
    );
    child.stdin?.write(JSON.stringify(stdinPayload));
    child.stdin?.end();
  });
}
var AGENT_NAMES = {
  orchestrator: "Agente Orquestrador",
  sql_agent: "Agente SQL",
  python_agent: "Agente Python",
  viz_agent: "Agente Visualiza\xE7\xE3o",
  analyst_agent: "Agente Analista"
};
function makeStepRecorder(steps) {
  return (step) => {
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agentName: AGENT_NAMES[step.agent],
      ...step
    });
  };
}
function parseJsonObject(raw) {
  if (!raw || typeof raw !== "string") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
function resolveChartType(preferred, fallback, pointCount) {
  const chartType = preferred || fallback;
  return chartType === "pie" && pointCount > 6 ? "bar" : chartType;
}
function makeLogger(logs) {
  return (agent, level, message) => {
    logs.push({
      id: `log_${crypto.randomBytes(4).toString("hex")}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      level,
      agent,
      message
    });
  };
}
function truncateMatrix(rows, limit = 15) {
  return rows.slice(0, limit).map(
    (row) => row.map((v) => {
      if (v === null || v === void 0) return "NULL";
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? "Sim" : "N\xE3o";
      return String(v);
    })
  );
}
function buildChartFromRealOutputs(plan, sqlResult, pythonResult) {
  if (pythonResult && !pythonResult.error) {
    const pyChart = pythonResult.result.chart;
    if (pyChart && Array.isArray(pyChart.data) && pyChart.data.length > 0) {
      const cleanData = pyChart.data.filter((d) => typeof d.primary === "number" && Number.isFinite(d.primary)).slice(0, 12);
      if (cleanData.length > 0) {
        return {
          title: pyChart.title || plan.vizGoal || "Visualiza\xE7\xE3o dos dados",
          chartType: resolveChartType(plan.preferredChartType, pyChart.chartType || "bar", cleanData.length),
          primaryLabel: pyChart.primaryLabel || "Valor",
          data: cleanData
        };
      }
    }
  }
  if (sqlResult && !sqlResult.error && sqlResult.columns.length >= 2 && sqlResult.rows.length > 0) {
    let labelIdx = -1;
    let numIdx = -1;
    for (let c = 0; c < sqlResult.columns.length; c++) {
      const values = sqlResult.rows.map((r) => r[c]).filter((v) => v !== null && v !== void 0);
      if (values.length === 0) continue;
      const numericRatio = values.filter((v) => typeof v === "number" && Number.isFinite(v)).length / values.length;
      if (numericRatio >= 0.8 && numIdx === -1) {
        numIdx = c;
      } else if (numericRatio < 0.5 && labelIdx === -1) {
        labelIdx = c;
      }
    }
    if (labelIdx === -1 && numIdx !== 0) labelIdx = 0;
    if (labelIdx !== -1 && numIdx !== -1) {
      const data = sqlResult.rows.slice(0, 12).map((r) => ({
        label: String(r[labelIdx] ?? "\u2014").slice(0, 18),
        primary: typeof r[numIdx] === "number" ? Number(r[numIdx]) : 0
      })).filter((d) => Number.isFinite(d.primary));
      if (data.length > 0) {
        return {
          title: plan.vizGoal || `${sqlResult.columns[numIdx]} por ${sqlResult.columns[labelIdx]}`,
          chartType: resolveChartType(plan.preferredChartType, "bar", data.length),
          primaryLabel: sqlResult.columns[numIdx],
          data
        };
      }
    }
  }
  return void 0;
}
function deriveRowsUsed(sqlResult, pythonResult) {
  if (sqlResult && !sqlResult.error) return sqlResult.rowCount;
  const result = pythonResult?.result;
  if (result) {
    for (const key of ["rowCount", "filteredRows", "validRows", "count", "matchedRowCount"]) {
      const value = result[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    const table = result.table;
    if (Array.isArray(table?.rows)) return table.rows.length;
  }
  return null;
}
function buildTableFromOutputs(sqlResult, pythonResult) {
  if (pythonResult && !pythonResult.error) {
    const t = pythonResult.result.table;
    if (t && Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.length > 0) {
      return { title: t.title, columns: t.columns, rows: t.rows.slice(0, 15) };
    }
  }
  if (sqlResult && !sqlResult.error && sqlResult.columns.length > 0 && sqlResult.rows.length > 0) {
    return {
      title: `Resultado SQL (${sqlResult.rowCount} linha${sqlResult.rowCount === 1 ? "" : "s"})`,
      columns: sqlResult.columns,
      rows: truncateMatrix(sqlResult.rows, 15)
    };
  }
  return void 0;
}
async function executeMultiAgentAnalysis(params) {
  const overallStart = performance.now();
  const traceId = `trc_${crypto.randomBytes(8).toString("hex")}`;
  const logs = [];
  const steps = [];
  const log = makeLogger(logs);
  const recordStep = makeStepRecorder(steps);
  const officialMetrics = params.officialMetrics || [];
  const sqlExamples = params.sqlExamples || [];
  const hasDataset = Boolean(
    params.datasetMeta && params.currentCsvPath && fs4.existsSync(params.currentCsvPath)
  );
  log("orchestrator", "info", `Pergunta recebida: "${params.question.slice(0, 120)}"`);
  for (const metric of officialMetrics) {
    log(
      "orchestrator",
      "info",
      `M\xE9trica oficial do gloss\xE1rio citada: ${metric.name} v${metric.version} (${metric.id}) via "${metric.matchedTerm}".`
    );
  }
  for (const example of sqlExamples) {
    log(
      "orchestrator",
      "info",
      `Exemplo de corre\xE7\xE3o aprovada recuperado: ${example.id} (similaridade ${example.score}).`
    );
  }
  if (!hasDataset) {
    log("orchestrator", "warn", "Nenhuma base real carregada na sess\xE3o. Solicitando importa\xE7\xE3o antes de executar agentes.");
    const noDataMsg = "N\xE3o h\xE1 nenhuma base de dados real carregada nesta sess\xE3o. Importe um arquivo CSV, XLSX ou XLS na p\xE1gina **Importar dados** para que o Orquestrador possa acionar os agentes SQL, Python, Visualiza\xE7\xE3o e Analista sobre seus registros reais.";
    recordStep({
      agent: "orchestrator",
      title: "Verifica\xE7\xE3o inicial da base",
      status: "completed",
      durationMs: Math.round(performance.now() - overallStart),
      toolsUsed: [],
      summary: "Nenhuma base ativa encontrada na sess\xE3o."
    });
    return {
      id: traceId,
      question: params.question,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      status: "partial",
      retryCount: 0,
      totalDurationMs: Math.round(performance.now() - overallStart),
      model: ORCHESTRATOR_MODEL,
      steps,
      logs,
      metrics: [],
      confidenceSeal: computeConfidenceSeal({
        analystApproved: null,
        rowsUsed: 0,
        caveats: ["Nenhuma base real carregada na sess\xE3o."]
      }),
      finalAnswer: noDataMsg
    };
  }
  const dsMeta = params.datasetMeta;
  const csvPath = params.currentCsvPath;
  const schemaCheck = await runPythonJson(params.sqlScriptPath, [], {
    action: "schema",
    currentCsv: csvPath
  });
  const sqliteSchema = schemaCheck.ok ? schemaCheck.data?.schema : null;
  if (schemaCheck.ok) {
    log("orchestrator", "info", `Metadados carregados da base "${dsMeta.name}" (${dsMeta.sizeLabel}).`);
  } else {
    log("orchestrator", "warn", `Aviso ao ler schema SQLite: ${schemaCheck.error}`);
  }
  const historyText = params.history.slice(-6).map((h) => `${h.role === "user" ? "Usu\xE1rio" : "Assistente"}: ${h.content.slice(0, 300)}`).join("\n");
  const orchStart = performance.now();
  let plan;
  let orchestratorModel = ORCHESTRATOR_MODEL;
  let orchestratorProvider = params.provider;
  try {
    const planResult = await callJsonGemini({
      agentRole: "orchestrator",
      category: "complex_reasoning",
      provider: params.provider,
      systemInstruction: [
        "Voc\xEA \xE9 o AGENTE ORQUESTRADOR de uma plataforma profissional de an\xE1lise de dados.",
        'Analise a pergunta do usu\xE1rio em portugu\xEAs, os metadados reais da tabela "dados" e o hist\xF3rico recente.',
        "Defina um plano enxuto e real indicando quais agentes especializados acionar:",
        "- Agente SQL (requiresSql): \xF3timo para filtrar, listar, conferir totais exatos, agrupamentos e rankings tabulares.",
        "- Agente Python (requiresPython): escolha EXATAMENTE UMA ferramenta entre:",
        '  get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations, statistical_suite (m\xE9dia, mediana, moda, soma, contagem, desvio padr\xE3o, vari\xE2ncia, anomalias IQR/Z-score e tend\xEAncia linear SciPy; requer {"column":"..."}).',
        "  Preencha pythonArgsJson como uma string JSON v\xE1lida contendo apenas argumentos compat\xEDveis com colunas REAIS da base.",
        "- Agente Visualiza\xE7\xE3o (requiresVisualization): true quando houver compara\xE7\xE3o, ranking, s\xE9rie temporal ou distribui\xE7\xE3o que fa\xE7a sentido exibir em gr\xE1fico.",
        "- Se faltarem colunas na base para responder \xE0 pergunta, preencha missingDataWarning claramente.",
        "NUNCA invente nomes de colunas que n\xE3o existam nos metadados."
      ].join("\n"),
      prompt: [
        `PERGUNTA: ${params.question}`,
        params.extraGuidance ? `ORIENTA\xC7\xC3O EXTRA PARA REEXECU\xC7\xC3O: ${params.extraGuidance}` : "",
        historyText ? `HIST\xD3RICO RECENTE:
${historyText}` : "",
        `BASE ATIVA: ${dsMeta.name} (${dsMeta.originalFileName})`,
        `METADADOS E SCHEMA REAL:
${JSON.stringify({ geminiContext: dsMeta.geminiContext, sqliteSchema })}`
      ].filter(Boolean).join("\n\n"),
      schema: {
        type: "object",
        properties: {
          intent: { type: "string" },
          rationale: { type: "string" },
          requiresSql: { type: "boolean" },
          sqlGoal: { type: "string" },
          requiresPython: { type: "boolean" },
          pythonTool: { type: "string" },
          pythonGoal: { type: "string" },
          pythonArgsJson: { type: "string" },
          requiresVisualization: { type: "boolean" },
          vizGoal: { type: "string" },
          preferredChartType: { type: "string", enum: ["bar", "area", "pie"] },
          missingDataWarning: { type: "string" }
        },
        required: ["intent", "rationale", "requiresSql", "requiresPython", "requiresVisualization"]
      }
    });
    plan = planResult.data;
    orchestratorModel = planResult.model;
    orchestratorProvider = planResult.provider;
    log("orchestrator", "info", `Provedor de IA do planejamento: ${planResult.provider} (${planResult.model}).`);
    const rawArgsStr = plan.pythonArgsJson;
    plan.pythonArgs = parseJsonObject(rawArgsStr);
    if (plan.requiresPython && (!plan.pythonTool || !ALLOWED_PYTHON_TOOLS.has(plan.pythonTool))) {
      plan.pythonTool = "get_descriptive_statistics";
    }
    recordStep({
      agent: "orchestrator",
      title: "Interpreta\xE7\xE3o e planejamento",
      status: "completed",
      durationMs: Math.round(performance.now() - orchStart),
      toolsUsed: ["get_dataset_metadata"],
      summary: plan.intent,
      outputPreview: {
        rationale: plan.rationale,
        requiresSql: plan.requiresSql,
        requiresPython: plan.requiresPython,
        pythonTool: plan.pythonTool,
        requiresVisualization: plan.requiresVisualization,
        missingDataWarning: plan.missingDataWarning || void 0
      }
    });
    log(
      "orchestrator",
      "success",
      `Plano definido: SQL=${plan.requiresSql ? "Sim" : "N\xE3o"}, Python=${plan.requiresPython ? plan.pythonTool : "N\xE3o"}, Gr\xE1fico=${plan.requiresVisualization ? plan.preferredChartType || "bar" : "N\xE3o"}.`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha no planejamento do Agente Orquestrador.";
    log("orchestrator", "error", msg);
    recordStep({
      agent: "orchestrator",
      title: "Interpreta\xE7\xE3o e planejamento",
      status: "failed",
      durationMs: Math.round(performance.now() - orchStart),
      toolsUsed: [],
      summary: msg,
      error: msg
    });
    throw err;
  }
  const runSqlAgent = async (goal, extraHint) => {
    const sqlStart = performance.now();
    let lastError = "";
    let lastSql = "";
    let attempts = 0;
    for (let i = 0; i < MAX_SQL_ATTEMPTS; i++) {
      attempts = i + 1;
      log("sql_agent", "info", i === 0 ? `Gerando consulta SQL: ${goal}` : `Corrigindo consulta SQL (tentativa ${attempts}): ${lastError}`);
      const sqlGen = (await callJsonGemini({
        agentRole: "sql_agent",
        category: "sql_generation",
        task: "generate_sql",
        provider: params.provider,
        systemInstruction: [
          "Voc\xEA \xE9 o AGENTE SQL especializado em SQLite somente leitura.",
          'Escreva UMA \xFAnica consulta SELECT ou WITH ... SELECT v\xE1lida para a tabela chamada exatamente "dados".',
          "Use aspas duplas em nomes de colunas que contenham espa\xE7os ou caracteres especiais.",
          "NUNCA use DROP, DELETE, UPDATE, INSERT, ALTER, CREATE, PRAGMA ou m\xFAltiplos statements.",
          "Limite resultados com LIMIT (m\xE1ximo 50)."
        ].join("\n"),
        prompt: [
          `OBJETIVO SQL: ${goal}`,
          `PERGUNTA ORIGINAL: ${params.question}`,
          extraHint ? `ORIENTA\xC7\xC3O DE REEXECU\xC7\xC3O: ${extraHint}` : "",
          lastError ? `ERRO DA TENTATIVA ANTERIOR: ${lastError}
SQL ANTERIOR: ${lastSql}` : "",
          officialMetrics.length > 0 ? `M\xC9TRICAS OFICIAIS DO GLOSS\xC1RIO (a pergunta cita estas m\xE9tricas; use a f\xF3rmula oficial, adaptando apenas o nome da tabela para "dados" e colunas inexistentes):
${officialMetrics.map(
            (m) => `- ${m.name} (v${m.version}, termo citado: "${m.matchedTerm}"): ${m.formula}${m.defaultFilters ? ` | filtros padr\xE3o: ${m.defaultFilters}` : ""}`
          ).join("\n")}` : "",
          sqlExamples.length > 0 ? `EXEMPLOS DE CORRE\xC7\xD5ES APROVADAS (pergunta \u2192 SQL correto; use como refer\xEAncia de l\xF3gica e estilo, adaptando a tabela real para "dados"):
${sqlExamples.map(
            (e) => `- PERGUNTA: ${e.question}
  SQL CORRETO: ${e.correctedSql}
  SIMILARIDADE: ${e.score}`
          ).join("\n")}` : "",
          `SCHEMA REAL DA TABELA "dados":
${JSON.stringify(sqliteSchema || dsMeta.geminiContext)}`
        ].filter(Boolean).join("\n\n"),
        schema: {
          type: "object",
          properties: {
            sql: { type: "string" },
            explanation: { type: "string" }
          },
          required: ["sql", "explanation"]
        }
      })).data;
      lastSql = sqlGen.sql;
      const execRes = await runPythonJson(params.sqlScriptPath, [], {
        action: "query",
        currentCsv: csvPath,
        sql: lastSql
      });
      if (execRes.ok && execRes.data) {
        const out = {
          sql: String(execRes.data.sql || lastSql),
          columns: execRes.data.columns || [],
          rows: execRes.data.rows || [],
          rowCount: Number(execRes.data.rowCount || 0),
          truncated: Boolean(execRes.data.truncated),
          executionMs: Number(execRes.data.executionMs || 0),
          attempts
        };
        log("sql_agent", "success", `SQL executado (${out.rowCount} linhas em ${out.executionMs} ms, tentativa ${attempts}).`);
        recordStep({
          agent: "sql_agent",
          title: extraHint ? "Reexecu\xE7\xE3o de consulta SQL" : "Consulta SQL validada",
          status: attempts > 1 || extraHint ? "retried" : "completed",
          durationMs: Math.round(performance.now() - sqlStart),
          toolsUsed: ["sqlite_readonly_engine"],
          summary: `${out.rowCount} linha(s) retornada(s) em ${out.executionMs} ms`,
          inputPreview: { goal, sql: out.sql, attempts },
          outputPreview: { columns: out.columns, sampleRows: out.rows.slice(0, 6) }
        });
        return out;
      }
      lastError = execRes.error || "Erro desconhecido ao executar SQL.";
      log("sql_agent", "warn", `Falha SQL na tentativa ${attempts}: ${lastError}`);
    }
    const failedOut = {
      sql: lastSql,
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs: Math.round(performance.now() - sqlStart),
      attempts,
      error: lastError
    };
    recordStep({
      agent: "sql_agent",
      title: "Consulta SQL",
      status: "failed",
      durationMs: Math.round(performance.now() - sqlStart),
      toolsUsed: ["sqlite_readonly_engine"],
      summary: `Falha ap\xF3s ${attempts} tentativas: ${lastError}`,
      inputPreview: { goal, sql: lastSql },
      error: lastError
    });
    return failedOut;
  };
  const runPythonAgent = async (toolName, args, isRetry = false) => {
    const pyStart = performance.now();
    const safeTool = ALLOWED_PYTHON_TOOLS.has(toolName) ? toolName : "get_descriptive_statistics";
    log("python_agent", "info", `${isRetry ? "Reexecutando" : "Executando"} ferramenta Pandas "${safeTool}".`);
    const pyRes = await runPythonJson(params.analyticsScriptPath, ["--tool", safeTool], {
      currentCsv: csvPath,
      arguments: args
    });
    const elapsed = Math.round(performance.now() - pyStart);
    if (pyRes.ok && pyRes.data) {
      const resultObj = pyRes.data.result || {};
      const toolErr = typeof resultObj.error === "string" ? resultObj.error : void 0;
      if (toolErr) {
        log("python_agent", "warn", `Ferramenta "${safeTool}" retornou aviso: ${toolErr}`);
      } else {
        log("python_agent", "success", `Ferramenta "${safeTool}" conclu\xEDda em ${elapsed} ms.`);
      }
      recordStep({
        agent: "python_agent",
        title: isRetry ? `Reexecu\xE7\xE3o Pandas (${safeTool})` : `An\xE1lise Pandas (${safeTool})`,
        status: toolErr ? "failed" : isRetry ? "retried" : "completed",
        durationMs: elapsed,
        toolsUsed: [safeTool],
        summary: toolErr || `C\xE1lculos reais conclu\xEDdos em ${elapsed} ms`,
        inputPreview: args,
        outputPreview: {
          ...resultObj,
          chart: resultObj.chart ? "[gr\xE1fico estruturado]" : void 0
        },
        error: toolErr
      });
      return { tool: safeTool, arguments: args, result: resultObj, durationMs: elapsed, error: toolErr };
    }
    const errMsg = pyRes.error || "Erro ao executar ferramenta Python.";
    log("python_agent", "error", errMsg);
    recordStep({
      agent: "python_agent",
      title: `An\xE1lise Pandas (${safeTool})`,
      status: "failed",
      durationMs: elapsed,
      toolsUsed: [safeTool],
      summary: errMsg,
      inputPreview: args,
      error: errMsg
    });
    return { tool: safeTool, arguments: args, result: {}, durationMs: elapsed, error: errMsg };
  };
  let sqlResult;
  let pythonResult;
  let chart;
  let table;
  let analyst;
  let retryCount = 0;
  if (plan.requiresSql) {
    sqlResult = await runSqlAgent(plan.sqlGoal || params.question, params.extraGuidance);
  } else {
    recordStep({
      agent: "sql_agent",
      title: "Consulta SQL",
      status: "skipped",
      durationMs: 0,
      toolsUsed: [],
      summary: "Dispensado pelo Orquestrador para esta solicita\xE7\xE3o."
    });
  }
  if (plan.requiresPython) {
    pythonResult = await runPythonAgent(
      plan.pythonTool || "get_descriptive_statistics",
      plan.pythonArgs || {}
    );
  } else {
    recordStep({
      agent: "python_agent",
      title: "An\xE1lise estat\xEDstica Python",
      status: "skipped",
      durationMs: 0,
      toolsUsed: [],
      summary: "Dispensado pelo Orquestrador para esta solicita\xE7\xE3o."
    });
  }
  for (let round2 = 0; round2 <= MAX_ORCHESTRATOR_RETRIES; round2++) {
    const vizStart = performance.now();
    if (plan.requiresVisualization) {
      chart = buildChartFromRealOutputs(plan, sqlResult, pythonResult);
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (chart) {
        log("viz_agent", "success", `Gr\xE1fico "${chart.chartType}" gerado com ${chart.data.length} ponto(s) reais.`);
        recordStep({
          agent: "viz_agent",
          title: round2 > 0 ? "Atualiza\xE7\xE3o do gr\xE1fico" : "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: round2 > 0 ? "retried" : "completed",
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: ["chart_spec_builder"],
          summary: `Gr\xE1fico ${chart.chartType} (${chart.data.length} pontos reais)`,
          outputPreview: { title: chart.title, chartType: chart.chartType, points: chart.data.length }
        });
      } else {
        log("viz_agent", "warn", "N\xE3o houve s\xE9rie num\xE9rica tabular suficiente para gerar gr\xE1fico.");
        recordStep({
          agent: "viz_agent",
          title: "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: "skipped",
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: [],
          summary: "Dados insuficientes para plotagem autom\xE1tica."
        });
      }
    } else {
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (round2 === 0) {
        recordStep({
          agent: "viz_agent",
          title: "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: "skipped",
          durationMs: 0,
          toolsUsed: [],
          summary: "N\xE3o solicitado pelo plano do Orquestrador."
        });
      }
    }
    const analystStart = performance.now();
    analyst = (await callJsonGemini({
      agentRole: "analyst_agent",
      category: "statistical_interpretation",
      task: "interpret_results",
      provider: params.provider,
      systemInstruction: [
        "Voc\xEA \xE9 o AGENTE ANALISTA respons\xE1vel por AUDITAR os resultados reais produzidos pelos agentes SQL e Python e redigir a resposta final em portugu\xEAs do Brasil.",
        "REGRAS ESTRITAS:",
        "1. NUNCA invente n\xFAmeros, nomes, datas ou conclus\xF5es. Use somente os n\xFAmeros reais presentes nos outputs recebidos.",
        "2. Verifique se algum agente retornou erro, resultado vazio inesperado ou inconsist\xEAncia entre SQL e Python.",
        '3. Se um agente falhou ou retornou 0 linhas por filtro/coluna ajust\xE1vel E ainda houver possibilidade de corrigir, marque needsRetry=true, retryTarget="sql" ou "python", e forne\xE7a retryGuidance claro.',
        "4. Se n\xE3o houver dados ou colunas suficientes na base (missingDataWarning ou coluna inexistente), N\xC3O pe\xE7a retry in\xFAtil; marque approved=true, needsRetry=false e explique claramente a limita\xE7\xE3o e quais colunas existem.",
        "5. Escreva finalAnswer de modo claro, executivo e direto, usando formata\xE7\xE3o brasileira de n\xFAmeros (ex.: 1.234,56).",
        "6. Inclua at\xE9 4 indicadores reais em metrics (label + value)."
      ].join("\n"),
      prompt: [
        `PERGUNTA ORIGINAL: ${params.question}`,
        `RODADA DE VERIFICA\xC7\xC3O: ${round2 + 1} de ${MAX_ORCHESTRATOR_RETRIES + 1}`,
        `PLANO DO ORQUESTRADOR: ${JSON.stringify(plan)}`,
        sqlResult ? `RESULTADO REAL DO AGENTE SQL:
${JSON.stringify({ sql: sqlResult.sql, rowCount: sqlResult.rowCount, columns: sqlResult.columns, rows: sqlResult.rows.slice(0, 20), error: sqlResult.error })}` : "AGENTE SQL: n\xE3o acionado",
        pythonResult ? `RESULTADO REAL DO AGENTE PYTHON:
${JSON.stringify({ tool: pythonResult.tool, args: pythonResult.arguments, error: pythonResult.error, result: pythonResult.result })}` : "AGENTE PYTHON: n\xE3o acionado",
        chart ? `GR\xC1FICO GERADO: ${JSON.stringify({ title: chart.title, chartType: chart.chartType, points: chart.data.length })}` : "GR\xC1FICO: nenhum"
      ].join("\n\n"),
      schema: {
        type: "object",
        properties: {
          approved: { type: "boolean" },
          needsRetry: { type: "boolean" },
          retryTarget: { type: "string", enum: ["sql", "python", "none"] },
          retryReason: { type: "string" },
          retryGuidance: { type: "string" },
          issuesFound: { type: "array", items: { type: "string" } },
          finalAnswer: { type: "string" },
          metrics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                value: { type: "string" }
              },
              required: ["label", "value"]
            }
          }
        },
        required: ["approved", "needsRetry", "issuesFound", "finalAnswer", "metrics"]
      }
    })).data;
    const willRetry = round2 < MAX_ORCHESTRATOR_RETRIES && analyst.needsRetry && (analyst.retryTarget === "sql" || analyst.retryTarget === "python");
    recordStep({
      agent: "analyst_agent",
      title: willRetry ? "Revis\xE3o cr\xEDtica (reexecu\xE7\xE3o solicitada)" : "Auditoria e s\xEDntese final",
      status: willRetry ? "retried" : analyst.approved ? "completed" : "failed",
      durationMs: Math.round(performance.now() - analystStart),
      toolsUsed: ["consistency_verifier"],
      summary: willRetry ? `Nova execu\xE7\xE3o solicitada (${analyst.retryTarget}): ${analyst.retryReason || "ajustar an\xE1lise"}` : analyst.approved ? "Resultados verificados e aprovados." : "Ressalvas encontradas na an\xE1lise.",
      outputPreview: {
        approved: analyst.approved,
        issuesFound: analyst.issuesFound,
        retryTarget: analyst.retryTarget,
        retryReason: analyst.retryReason
      }
    });
    if (willRetry) {
      retryCount++;
      log(
        "orchestrator",
        "warn",
        `Agente Analista solicitou reexecu\xE7\xE3o de ${analyst.retryTarget?.toUpperCase()}: ${analyst.retryReason || "inconsist\xEAncia detectada"}.`
      );
      if (analyst.retryTarget === "sql") {
        sqlResult = await runSqlAgent(
          plan.sqlGoal || params.question,
          analyst.retryGuidance || analyst.retryReason
        );
      } else {
        let nextTool = plan.pythonTool || "get_descriptive_statistics";
        let nextArgs = plan.pythonArgs || {};
        try {
          const replan = (await callJsonGemini({
            agentRole: "orchestrator",
            category: "complex_reasoning",
            provider: params.provider,
            systemInstruction: [
              "Voc\xEA \xE9 o AGENTE ORQUESTRADOR ajustando uma chamada Python/Pandas ap\xF3s revis\xE3o do Agente Analista.",
              "Escolha EXATAMENTE UMA ferramenta entre: get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations, statistical_suite.",
              "Forne\xE7a argsJson (string JSON v\xE1lida) somente com colunas reais da base."
            ].join("\n"),
            prompt: [
              `PERGUNTA: ${params.question}`,
              `ORIENTA\xC7\xC3O DO ANALISTA: ${analyst.retryGuidance || analyst.retryReason || "corrigir argumentos"}`,
              `CHAMADA ANTERIOR: ${JSON.stringify({ tool: pythonResult?.tool, args: pythonResult?.arguments, error: pythonResult?.error })}`,
              `METADADOS REAIS:
${JSON.stringify(dsMeta.geminiContext)}`
            ].join("\n\n"),
            schema: {
              type: "object",
              properties: {
                tool: { type: "string" },
                argsJson: { type: "string" }
              },
              required: ["tool", "argsJson"]
            }
          })).data;
          if (ALLOWED_PYTHON_TOOLS.has(replan.tool)) {
            nextTool = replan.tool;
          }
          nextArgs = parseJsonObject(replan.argsJson);
        } catch (replanErr) {
          log("orchestrator", "warn", `N\xE3o foi poss\xEDvel replanejar Python; repetindo ferramenta atual: ${replanErr instanceof Error ? replanErr.message : "erro"}`);
        }
        pythonResult = await runPythonAgent(nextTool, nextArgs, true);
      }
      continue;
    }
    log("analyst_agent", "success", "S\xEDntese final validada e entregue ao Orquestrador.");
    break;
  }
  const totalDurationMs = Math.round(performance.now() - overallStart);
  const hasAnyError = Boolean(sqlResult?.error && pythonResult?.error);
  const status = hasAnyError ? "failed" : sqlResult?.error || pythonResult?.error ? "partial" : "completed";
  log("orchestrator", "success", `Fluxo multiagente finalizado em ${totalDurationMs} ms (status: ${status}, reexecu\xE7\xF5es: ${retryCount}).`);
  const confidenceSeal = computeConfidenceSeal({
    analystApproved: analyst ? analyst.approved : null,
    analystNeedsRetry: analyst?.needsRetry,
    analystIssuesCount: analyst?.issuesFound?.length ?? 0,
    retryCount,
    rowsUsed: deriveRowsUsed(sqlResult, pythonResult),
    officialMetricsUsed: officialMetrics.map((m) => ({ name: m.name, version: m.version })),
    correctionExamplesUsed: sqlExamples.length,
    caveats: [
      sqlResult?.error ? `Erro do agente SQL: ${sqlResult.error}` : "",
      pythonResult?.error ? `Erro do agente Python: ${pythonResult.error}` : ""
    ].filter(Boolean),
    errorCount: steps.filter((s) => s.status === "failed").length
  });
  return {
    id: traceId,
    question: params.question,
    datasetId: dsMeta.id,
    datasetName: dsMeta.name,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    status,
    retryCount,
    totalDurationMs,
    provider: orchestratorProvider,
    model: orchestratorModel,
    plan,
    steps,
    logs,
    sqlResult,
    pythonResult,
    chart,
    table,
    metrics: analyst?.metrics?.slice(0, 4) || [],
    analyst,
    metricLineage: officialMetrics.map((m) => ({
      id: m.id,
      name: m.name,
      version: m.version,
      matchedTerm: m.matchedTerm
    })),
    correctionLineage: sqlExamples.map((e) => ({ id: e.id, score: e.score })),
    confidenceSeal,
    finalAnswer: analyst?.finalAnswer || "N\xE3o foi poss\xEDvel concluir a s\xEDntese dos resultados."
  };
}

// server/dbStore.ts
import crypto2 from "node:crypto";
import path4 from "node:path";

// server/persistence/types.ts
var DEFAULT_WORKSPACE_ID = "default";
var SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]{1,120}$/;
function assertSafeSegment(value, label) {
  if (typeof value !== "string" || !SAFE_SEGMENT_RE.test(value) || value === "." || value === "..") {
    throw new Error(`Identificador inv\xE1lido para ${label}.`);
  }
  return value;
}
function assertSafeObjectKey(key) {
  const segments = key.split("/");
  if (segments.length === 0 || segments.length > 12) {
    throw new Error("Chave de objeto inv\xE1lida.");
  }
  for (const segment of segments) assertSafeSegment(segment, "objeto");
  return segments.join("/");
}

// server/persistence/sessionCache.ts
var SESSION_NAMESPACES = [
  "chats",
  "traces",
  "python_history",
  "bi_dashboards",
  "reports",
  "connections",
  "sql_history",
  "insights",
  "feedback"
];
var SessionMetadataCache = class {
  constructor(store, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.store = store;
    this.workspaceId = workspaceId;
    this.sessions = /* @__PURE__ */ new Map();
  }
  entry(sessionId) {
    let entry = this.sessions.get(sessionId);
    if (!entry) {
      entry = { values: /* @__PURE__ */ new Map(), dirty: /* @__PURE__ */ new Set(), loaded: false, loading: null };
      this.sessions.set(sessionId, entry);
    }
    return entry;
  }
  async hydrate(sessionId) {
    const entry = this.entry(sessionId);
    if (entry.loaded) return;
    if (entry.loading) return entry.loading;
    entry.loading = (async () => {
      for (const namespace of SESSION_NAMESPACES) {
        const record = await this.store.get(namespace, sessionId, this.workspaceId);
        if (record) entry.values.set(namespace, record.payload);
      }
      entry.loaded = true;
    })().finally(() => {
      entry.loading = null;
    });
    return entry.loading;
  }
  get(sessionId, namespace, fallback) {
    const value = this.entry(sessionId).values.get(namespace);
    return value ?? fallback;
  }
  set(sessionId, namespace, value) {
    const entry = this.entry(sessionId);
    entry.values.set(namespace, value);
    entry.dirty.add(namespace);
  }
  async flush(sessionId) {
    const entry = this.sessions.get(sessionId);
    if (!entry || entry.dirty.size === 0) return;
    const dirty = [...entry.dirty];
    entry.dirty.clear();
    for (const namespace of dirty) {
      await this.store.set(namespace, sessionId, entry.values.get(namespace) ?? null, this.workspaceId);
    }
  }
  async flushAll() {
    for (const sessionId of this.sessions.keys()) {
      await this.flush(sessionId);
    }
  }
  invalidate(sessionId) {
    this.sessions.delete(sessionId);
  }
};
var singleton2 = null;
function configureSessionMetadataCache(store) {
  singleton2 = new SessionMetadataCache(store);
  return singleton2;
}
function getSessionMetadataCache() {
  if (!singleton2) {
    throw new Error("SessionMetadataCache n\xE3o foi configurado.");
  }
  return singleton2;
}

// server/dbStore.ts
function getEncryptionKey(secret) {
  return crypto2.scryptSync(secret, "data-ai-agent-db-vault-v1", 32);
}
function encryptCredentials(creds, secret) {
  const key = getEncryptionKey(secret);
  const iv = crypto2.randomBytes(12);
  const cipher = crypto2.createCipheriv("aes-256-gcm", key, iv);
  const payload = JSON.stringify(creds);
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}
function decryptCredentials(blob, secret) {
  const parts = blob.split(".");
  if (parts.length !== 3) {
    throw new Error("Credencial armazenada em formato inv\xE1lido.");
  }
  const [ivB64, tagB64, encB64] = parts;
  const key = getEncryptionKey(secret);
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const enc = Buffer.from(encB64, "base64");
  const decipher = crypto2.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  return JSON.parse(decrypted);
}
function toPublicConnection(conn) {
  return {
    id: conn.id,
    name: conn.name,
    engine: conn.engine,
    host: conn.host,
    port: conn.port,
    database: conn.database,
    schema: conn.schema,
    sslMode: conn.sslMode,
    hasCredentials: Boolean(conn.encryptedCredentials),
    status: conn.status,
    serverVersion: conn.serverVersion,
    tableCount: conn.tableCount,
    lastChecked: conn.lastChecked,
    lastError: conn.lastError,
    allowedTables: conn.allowedTables || [],
    permissions: conn.permissions,
    createdAt: conn.createdAt,
    updatedAt: conn.updatedAt
  };
}
function parseConnectionUri(uri) {
  let normalized = uri.trim();
  if (normalized.startsWith("postgres://")) {
    normalized = "postgresql://" + normalized.slice("postgres://".length);
  }
  const parsed = new URL(normalized);
  if (parsed.protocol !== "postgresql:") {
    throw new Error("URI inv\xE1lida. Use o formato postgresql://usuario:senha@host:porta/banco");
  }
  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 5432;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const username = decodeURIComponent(parsed.username || "");
  const password = decodeURIComponent(parsed.password || "");
  const sslParam = (parsed.searchParams.get("sslmode") || "").toLowerCase();
  const isSupabase = host.toLowerCase().includes("supabase.co") || host.toLowerCase().includes("supabase.com");
  const validSsl = /* @__PURE__ */ new Set(["require", "verify-ca", "verify-full", "prefer", "disable"]);
  const sslMode = validSsl.has(sslParam) ? sslParam : "require";
  if (!host || !database || !username) {
    throw new Error("A URI precisa conter host, banco de dados e usu\xE1rio.");
  }
  return {
    host,
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 5432,
    database,
    username,
    password,
    sslMode,
    engine: isSupabase ? "supabase" : "postgresql"
  };
}
function sessionIdFromDir(sessionDir) {
  return path4.basename(sessionDir);
}
function readSessionItems(sessionDir, namespace) {
  return getSessionMetadataCache().get(sessionIdFromDir(sessionDir), namespace, []);
}
function writeSessionItems(sessionDir, namespace, list, limit) {
  getSessionMetadataCache().set(sessionIdFromDir(sessionDir), namespace, list.slice(0, limit));
}
function readConnectionsFile(sessionDir) {
  return readSessionItems(sessionDir, "connections");
}
function writeConnectionsFile(sessionDir, list) {
  writeSessionItems(sessionDir, "connections", list, 20);
}
function readSqlHistoryFile(sessionDir) {
  return readSessionItems(sessionDir, "sql_history");
}
function writeSqlHistoryFile(sessionDir, list) {
  writeSessionItems(sessionDir, "sql_history", list, 50);
}

// server/sqlAiHelper.ts
async function callJson(systemInstruction, prompt, schema, task = "generate_sql") {
  const result = await generateJsonWithAI({
    agentRole: "sql_agent",
    task,
    category: "sql_generation",
    systemInstruction,
    prompt,
    schema
  });
  return result.data;
}
async function generateSqlWithAi(params) {
  const dialectLabel = params.dialect === "sqlite" ? "SQLite (SQLAlchemy)" : "PostgreSQL / Supabase";
  return callJson(
    [
      `Voc\xEA \xE9 um especialista em SQL (${dialectLabel}).`,
      "Gere APENAS UMA consulta SELECT (ou WITH ... SELECT) v\xE1lida, segura e pronta para execu\xE7\xE3o.",
      "REGRAS OBRIGAT\xD3RIAS:",
      "1. Utilize EXCLUSIVAMENTE as tabelas e colunas listadas no schema autorizado fornecido. NUNCA invente tabelas ou colunas.",
      "2. Utilize os relacionamentos (foreign keys) reais quando precisar fazer JOIN.",
      "3. Sempre adicione LIMIT (m\xE1ximo " + params.maxRows + ") quando a consulta listar registros.",
      "4. Quando o usu\xE1rio filtrar por um valor vari\xE1vel (ex.: data, status, cliente, categoria), prefira par\xE2metros nomeados no formato :nome_param para prote\xE7\xE3o contra SQL Injection.",
      "5. Nunca gere DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE ou m\xFAltiplos statements.",
      '6. Se o schema autorizado n\xE3o possuir colunas suficientes para responder \xE0 pergunta, retorne sql="" e explique claramente em warning.',
      "7. Escreva explanation e warning em portugu\xEAs do Brasil claro e objetivo."
    ].join("\n"),
    [
      `DIALETO: ${dialectLabel}`,
      `PERGUNTA DO USU\xC1RIO: ${params.question}`,
      `SCHEMA AUTORIZADO (SOMENTE TABELAS PERMITIDAS):
${JSON.stringify(params.authorizedSchema)}`
    ].join("\n\n"),
    {
      type: "object",
      properties: {
        sql: { type: "string" },
        explanation: { type: "string" },
        tablesUsed: { type: "array", items: { type: "string" } },
        paramsSuggested: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              description: { type: "string" },
              example: { type: "string" }
            },
            required: ["name", "description", "example"]
          }
        },
        warning: { type: "string" }
      },
      required: ["sql", "explanation", "tablesUsed", "paramsSuggested"]
    }
  );
}
async function explainSqlWithAi(params) {
  return callJson(
    [
      "Voc\xEA \xE9 um analista de dados s\xEAnior explicando consultas SQL em portugu\xEAs do Brasil claro.",
      "Explique com precis\xE3o t\xE9cnica, sem inventar tabelas ou colunas ausentes.",
      "Aponte poss\xEDveis gargalos de performance (ex.: SELECT *, aus\xEAncia de LIMIT, filtros sem \xEDndice) e observa\xE7\xF5es de seguran\xE7a (uso de par\xE2metros nomeados, somente leitura)."
    ].join("\n"),
    [
      `DIALETO: ${params.dialect}`,
      `CONSULTA SQL:
${params.sql}`,
      params.validationWarnings?.length ? `AVISOS DO VALIDADOR: ${params.validationWarnings.join(" | ")}` : "",
      params.authorizedSchema ? `SCHEMA AUTORIZADO:
${JSON.stringify(params.authorizedSchema)}` : ""
    ].filter(Boolean).join("\n\n"),
    {
      type: "object",
      properties: {
        summary: { type: "string" },
        steps: { type: "array", items: { type: "string" } },
        tablesAndRelations: { type: "array", items: { type: "string" } },
        performanceTips: { type: "array", items: { type: "string" } },
        securityNotes: { type: "array", items: { type: "string" } }
      },
      required: ["summary", "steps", "tablesAndRelations", "performanceTips", "securityNotes"]
    },
    "interpret_results"
  );
}

// server/pythonAiHelper.ts
async function generatePythonAnalysisCode(params) {
  const result = await generateJsonWithAI({
    agentRole: "python_agent",
    task: "generate_python",
    category: "python_generation",
    systemInstruction: [
      "Voc\xEA \xE9 um cientista de dados especialista em Python (Pandas, NumPy, SciPy e statistics).",
      "Escreva c\xF3digo Python limpo, real e pronto para rodar no sandbox isolado do DATA AI AGENT.",
      "AMBIENTE J\xC1 INJETADO NO SANDBOX:",
      "- df (pandas DataFrame com os dados reais da base ativa)",
      "- pd, np, scipy, stats (scipy.stats), statistics, math, datetime",
      '- result_table(df_ou_series, title="...") para exibir tabelas formatadas',
      '- result_chart(df_resumido, x="col_x", y="col_y", chart_type="bar|area|pie", title="...") para plotar gr\xE1fico real',
      "- result_metric(label, valor) para destacar indicadores KPI",
      "REGRAS OBRIGAT\xD3RIAS DE SEGURAN\xC7A:",
      "1. NUNCA importe os, sys, subprocess, socket, urllib, requests, pathlib, shutil, io, pickle, ctypes, importlib ou open().",
      "2. NUNCA use read_csv, to_csv, read_excel, eval, exec, df.query() ou atributos iniciados por _ ou __.",
      "3. Use APENAS nomes reais de colunas presentes nos metadados fornecidos. Nunca invente colunas.",
      '4. Trate valores nulos (dropna / pd.to_numeric(..., errors="coerce")) antes de c\xE1lculos estat\xEDsticos ou SciPy.',
      "5. Escreva title e explanation em portugu\xEAs do Brasil claro."
    ].join("\n"),
    prompt: [
      `SOLICITA\xC7\xC3O DO USU\xC1RIO: ${params.prompt}`,
      params.datasetMeta ? `BASE ATIVA (vari\xE1vel 'df' j\xE1 carregada em mem\xF3ria): ${params.datasetMeta.name}
METADADOS REAIS:
${JSON.stringify(params.datasetMeta.geminiContext)}` : "Nenhuma base carregada (df \xE9 um DataFrame vazio)."
    ].join("\n\n"),
    schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        code: { type: "string" },
        explanation: { type: "string" },
        librariesUsed: { type: "array", items: { type: "string" } },
        warning: { type: "string" }
      },
      required: ["title", "code", "explanation", "librariesUsed"]
    }
  });
  return result.data;
}

// server/biAiHelper.ts
async function recommendChartWithAi(params) {
  const result = await generateJsonWithAI({
    agentRole: "viz_agent",
    task: "analyze_data",
    category: "data_analysis",
    systemInstruction: [
      "Voc\xEA \xE9 um especialista em Business Intelligence e Visualiza\xE7\xE3o de Dados.",
      "Escolha o MELHOR tipo de gr\xE1fico e as colunas REAIS da base para responder \xE0 pergunta do usu\xE1rio.",
      "TIPOS PERMITIDOS:",
      '- "bar": rankings, totais ou m\xE9dias por categoria.',
      '- "line": evolu\xE7\xE3o temporal cont\xEDnua ou tend\xEAncias ao longo de datas.',
      '- "area": volume acumulado ou tend\xEAncia temporal enfatizando magnitude.',
      '- "pie": participa\xE7\xE3o proporcional com at\xE9 6-8 categorias.',
      '- "scatter": rela\xE7\xE3o/correla\xE7\xE3o entre duas colunas num\xE9ricas distintas (defina xCol e yCol num\xE9ricas).',
      '- "histogram": distribui\xE7\xE3o de frequ\xEAncia de uma \xFAnica coluna num\xE9rica (defina yCol num\xE9rica).',
      '- "heatmap": matriz de intensidade entre 2 dimens\xF5es categ\xF3ricas (xCol, seriesCol, opcional yCol) OU correla\xE7\xE3o de Pearson (defina xCol="__corr__").',
      '- "comparison": compara\xE7\xE3o lado a lado entre uma dimens\xE3o principal (xCol) e uma s\xE9rie de compara\xE7\xE3o (seriesCol) medindo yCol.',
      "REGRAS ESTRITAS:",
      '1. Use APENAS nomes exatos de colunas existentes em allColumns (ou "__period__" para eixo temporal agrupado, ou "__corr__" para matriz de correla\xE7\xE3o).',
      "2. Nunca invente colunas, n\xFAmeros ou conclus\xF5es.",
      '3. Se a pergunta pedir algo sem coluna correspondente na base, escolha o gr\xE1fico real mais pr\xF3ximo dispon\xEDvel e explique a limita\xE7\xE3o no campo "warning".',
      '4. Escreva "title", "rationale" (explicando por que este gr\xE1fico \xE9 ideal para a pergunta e tipo de dado) e "warning" em portugu\xEAs do Brasil claro.'
    ].join("\n"),
    prompt: [
      `PERGUNTA DO USU\xC1RIO: ${params.question}`,
      `BASE REAL: ${params.datasetName}`,
      `COLUNAS POR TIPO:
${JSON.stringify(params.schema)}`,
      `METADADOS DA BASE:
${JSON.stringify(params.geminiContext)}`
    ].join("\n\n"),
    schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        chartType: {
          type: "string",
          enum: ["bar", "line", "pie", "scatter", "histogram", "area", "heatmap", "comparison"]
        },
        xCol: { type: "string" },
        yCol: { type: "string" },
        seriesCol: { type: "string" },
        agg: {
          type: "string",
          enum: ["sum", "mean", "median", "max", "min", "count"]
        },
        limit: { type: "integer" },
        rationale: { type: "string" },
        warning: { type: "string" }
      },
      required: ["title", "chartType", "agg", "limit", "rationale"]
    }
  });
  return result.data;
}

// server/reportAiHelper.ts
async function generateExecutiveNarrative(params) {
  const result = await generateJsonWithAI({
    agentRole: "analyst_agent",
    task: "interpret_results",
    category: "executive_report",
    systemInstruction: [
      "Voc\xEA \xE9 um Diretor de Analytics / Consultor Executivo redigindo um relat\xF3rio profissional em portugu\xEAs do Brasil para gestores e diretoria.",
      "RIGOR ABSOLUTO COM DADOS REAIS:",
      "1. Use APENAS os n\xFAmeros, categorias, regi\xF5es, datas e anomalias presentes no JSON fornecido. NUNCA invente n\xFAmeros, percentuais ou causas externas n\xE3o comprovadas.",
      '2. Se a base tiver poucos registros (< 30), valores ausentes relevantes, ou n\xE3o possuir coluna temporal/regi\xE3o, classifique confidenceLevel como "limitada" (ou "moderada") e explique explicitamente em dataLimitations.',
      '3. NUNCA apresente recomenda\xE7\xF5es como certezas quando os dados n\xE3o forem suficientes: use linguagem prudente ("os dados sugerem", "recomenda-se validar", "h\xE1 ind\xEDcio preliminar").',
      "4. Escreva textos claros, objetivos, executivos e sem jarg\xF5es t\xE9cnicos desnecess\xE1rios.",
      "5. Em keyFindings, liste 3 a 5 descobertas concretas com os n\xFAmeros reais. Em recommendations, liste 2 a 4 pr\xF3ximos passos pr\xE1ticos condicionados \xE0 sufici\xEAncia dos dados."
    ].join("\n"),
    prompt: [
      `T\xCDTULO DO RELAT\xD3RIO: ${params.title}`,
      `FOCO / CATEGORIA: ${params.category}`,
      `BASE REAL ANALISADA: ${params.datasetName}`,
      `PERFIL DA BASE:
${JSON.stringify(params.datasetInfo)}`,
      `RESULTADOS REAIS CALCULADOS PELO PYTHON (KPIs, tend\xEAncias, compara\xE7\xF5es, anomalias, rankings):
${JSON.stringify(params.overview)}`,
      params.extraInstructions ? `INSTRU\xC7\xC3O ADICIONAL DO GESTOR: ${params.extraInstructions}` : ""
    ].filter(Boolean).join("\n\n"),
    schema: {
      type: "object",
      properties: {
        executiveSummary: { type: "string" },
        comparisonsSummary: { type: "string" },
        trendsSummary: { type: "string" },
        anomaliesSummary: { type: "string" },
        keyFindings: { type: "array", items: { type: "string" } },
        conclusions: { type: "string" },
        recommendations: { type: "array", items: { type: "string" } },
        confidenceLevel: { type: "string", enum: ["alta", "moderada", "limitada"] },
        dataLimitations: { type: "string" }
      },
      required: [
        "executiveSummary",
        "comparisonsSummary",
        "trendsSummary",
        "anomaliesSummary",
        "keyFindings",
        "conclusions",
        "recommendations",
        "confidenceLevel",
        "dataLimitations"
      ]
    }
  });
  return result.data;
}

// server/ai/api/aiRoutes.ts
import { Router as Router2 } from "express";

// server/ai/api/providerRoutes.ts
import { Router } from "express";

// server/authGuard.ts
import crypto3 from "node:crypto";
import fs5 from "node:fs";
import path5 from "node:path";
var GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var INITIAL_ADMIN_EMAIL = "washingtonjesus.santos@ucsal.edu.br";
var certCache = null;
function resolveFirebaseProjectId() {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path5.resolve(process.cwd(), "firebase-applet-config.json");
    const raw = fs5.readFileSync(cfgPath, "utf-8");
    const parsed = JSON.parse(raw);
    return parsed.projectId?.trim() || "";
  } catch {
    return "";
  }
}
function getAllowedAdminEmails() {
  const envList = process.env.ADMIN_EMAILS?.trim();
  if (envList) {
    return new Set(
      envList.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
    );
  }
  return /* @__PURE__ */ new Set([INITIAL_ADMIN_EMAIL]);
}
async function fetchGooglePublicCerts() {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { method: "GET" });
  if (!res.ok) {
    throw new Error("N\xE3o foi poss\xEDvel obter certificados p\xFAblicos do Firebase Auth.");
  }
  const certs = await res.json();
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(60, Math.min(Number(maxAgeMatch[1]), 86400)) : 3600;
  certCache = { certs, expiresAt: now + ttlSec * 1e3 };
  return certs;
}
function decodeBase64UrlJson(segment) {
  try {
    const json = Buffer.from(segment, "base64url").toString("utf-8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
function isValidAdminApiToken(token) {
  const expected = process.env.ADMIN_API_TOKEN?.trim();
  if (!expected || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto3.timingSafeEqual(a, b);
}
async function verifyFirebaseIdToken(token, opts) {
  const projectId = opts?.projectId ?? resolveFirebaseProjectId();
  if (!projectId) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return null;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) return null;
  const nowSec = Math.floor(Date.now() / 1e3);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) return null;
  const certs = opts?.certsOverride ?? await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;
  const verifier = crypto3.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureOk = verifier.verify(certPem, Buffer.from(signatureB64, "base64url"));
  if (!signatureOk) return null;
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const emailVerified = payload.email_verified === true;
  const adminEmails = getAllowedAdminEmails();
  const isAdmin = Boolean(email && emailVerified && adminEmails.has(email));
  return {
    uid: payload.sub,
    email,
    emailVerified,
    name: typeof payload.name === "string" ? payload.name : void 0,
    isAdmin
  };
}
async function requireAuthenticatedAdmin(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      error: "Autentica\xE7\xE3o necess\xE1ria. Entre com uma conta Google de administrador para realizar esta altera\xE7\xE3o."
    });
    return;
  }
  if (isValidAdminApiToken(token)) {
    req.authUser = {
      uid: "admin-token",
      email: "admin@server",
      emailVerified: true,
      isAdmin: true
    };
    next();
    return;
  }
  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({
        ok: false,
        error: "Sess\xE3o de autentica\xE7\xE3o inv\xE1lida ou expirada. Fa\xE7a login novamente com sua conta Google."
      });
      return;
    }
    if (!user.emailVerified || !user.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Acesso restrito a administradores autorizados."
      });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(503).json({
      ok: false,
      error: "N\xE3o foi poss\xEDvel validar sua autentica\xE7\xE3o neste momento. Tente novamente em instantes."
    });
  }
}

// server/ai/api/providerRoutes.ts
function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
function sendAiError(res, err) {
  const status = err instanceof AIProviderError ? err.statusCode : 500;
  if (status >= 500) {
    console.error("[AI API Error]", err);
    res.status(status).json({
      ok: false,
      error: err instanceof AIProviderError && status !== 500 ? err.message : "Erro interno na camada de IA. Tente novamente em instantes."
    });
    return;
  }
  res.status(status).json({
    ok: false,
    error: err instanceof Error ? err.message : "Erro na requisi\xE7\xE3o de IA."
  });
}
var ALLOWED_PROVIDER_KEYS = /* @__PURE__ */ new Set([
  "enabled",
  "model",
  "priority",
  "maxRequestsPerDay",
  "monthlyBudgetUsd",
  "inputCostPerMillion",
  "outputCostPerMillion"
]);
function createProviderRouter(service) {
  const router = Router();
  router.get(
    "/",
    wrap((_req, res) => {
      res.json({ ok: true, providers: service.listProviders() });
    })
  );
  router.patch(
    "/:id",
    requireAuthenticatedAdmin,
    wrap((req, res) => {
      const id = req.params.id;
      if (!isAIProviderId(id)) {
        res.status(400).json({ ok: false, error: "Provedor de IA inv\xE1lido." });
        return;
      }
      const body = req.body ?? {};
      const forbidden = Object.keys(body).filter(
        (key) => /api.?key|secret|token|password/i.test(key) || !ALLOWED_PROVIDER_KEYS.has(key)
      );
      if (forbidden.length > 0) {
        res.status(400).json({
          ok: false,
          error: "Chaves de API e segredos nunca s\xE3o aceitos pela interface. Configure-os em vari\xE1veis de ambiente no servidor."
        });
        return;
      }
      if ("enabled" in body && typeof body.enabled !== "boolean") {
        res.status(400).json({ ok: false, error: 'O campo "enabled" deve ser booleano.' });
        return;
      }
      if ("model" in body && (typeof body.model !== "string" || !body.model.trim())) {
        res.status(400).json({ ok: false, error: 'O campo "model" deve ser um texto n\xE3o vazio.' });
        return;
      }
      for (const key of [
        "priority",
        "maxRequestsPerDay",
        "monthlyBudgetUsd",
        "inputCostPerMillion",
        "outputCostPerMillion"
      ]) {
        if (key in body && (!Number.isFinite(Number(body[key])) || Number(body[key]) < 0)) {
          res.status(400).json({ ok: false, error: `O campo "${key}" deve ser um n\xFAmero \u2265 0.` });
          return;
        }
      }
      service.updateProvider(id, body);
      const provider = service.listProviders().find((item) => item.id === id);
      res.json({ ok: true, provider });
    })
  );
  router.post(
    "/:id/test",
    wrap(async (req, res) => {
      const id = req.params.id;
      if (!isAIProviderId(id)) {
        res.status(400).json({ ok: false, error: "Provedor de IA inv\xE1lido." });
        return;
      }
      const connection = await service.testProvider(id);
      res.json({ ok: connection.status === "connected", connection });
    })
  );
  return router;
}

// server/rateLimiter.ts
function createSlidingRateLimiter(opts) {
  const buckets = /* @__PURE__ */ new Map();
  const maxKeys = opts.maxKeys ?? 5e3;
  let lastSweepAt = Date.now();
  const sweep = (now) => {
    for (const [key, timestamps] of buckets) {
      const alive = timestamps.filter((ts) => ts > now - opts.windowMs);
      if (alive.length === 0) {
        buckets.delete(key);
      } else if (alive.length !== timestamps.length) {
        buckets.set(key, alive);
      }
    }
    lastSweepAt = now;
  };
  return (req, res, next) => {
    const key = `${req.sessionId || "anon"}:${req.ip || "unknown"}`;
    const now = Date.now();
    if (now - lastSweepAt >= opts.windowMs) {
      sweep(now);
    }
    const recent = (buckets.get(key) ?? []).filter((ts) => ts > now - opts.windowMs);
    if (recent.length >= opts.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({ ok: false, error: opts.message, retryAfterSec });
      return;
    }
    recent.push(now);
    buckets.delete(key);
    buckets.set(key, recent);
    while (buckets.size > maxKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === void 0) break;
      buckets.delete(oldestKey);
    }
    next();
  };
}

// server/ai/api/aiRoutes.ts
var ALLOWED_CONFIG_KEYS = /* @__PURE__ */ new Set([
  "mode",
  "defaultProvider",
  "agentAssignments",
  "routingRules",
  "allowFallback",
  "sharingPolicy",
  "requestTimeoutMs",
  "comparisonWeights"
]);
function badRequest(res, error) {
  res.status(400).json({ ok: false, error });
}
function hasOnlyValidProviders(list) {
  return Array.isArray(list) && list.every((item) => isAIProviderId(item));
}
function requirePrompt(res, prompt, errorMessage = "Informe um prompt.") {
  if (typeof prompt !== "string" || !prompt.trim()) {
    badRequest(res, errorMessage);
    return null;
  }
  return prompt;
}
function createAiRouter(service) {
  const router = Router2();
  const limiter = createSlidingRateLimiter({
    windowMs: 6e4,
    maxRequests: 30,
    message: "Limite de 30 chamadas de IA por minuto atingido. Aguarde e tente novamente."
  });
  router.use("/providers", createProviderRouter(service));
  router.get(
    "/config",
    wrap((_req, res) => {
      res.json({ ok: true, config: service.getConfig() });
    })
  );
  router.put(
    "/config",
    requireAuthenticatedAdmin,
    wrap((req, res) => {
      const body = req.body ?? {};
      const unknown = Object.keys(body).filter((key) => !ALLOWED_CONFIG_KEYS.has(key));
      if (unknown.length > 0) {
        return badRequest(res, `Campos n\xE3o permitidos: ${unknown.join(", ")}.`);
      }
      if (body.mode && !["manual", "auto", "compare"].includes(String(body.mode))) {
        return badRequest(res, "Modo de IA inv\xE1lido.");
      }
      if (body.defaultProvider && !isAIProviderId(body.defaultProvider)) {
        return badRequest(res, "Provedor padr\xE3o inv\xE1lido.");
      }
      if (body.sharingPolicy && !["allowed", "ask", "blocked"].includes(String(body.sharingPolicy))) {
        return badRequest(res, "Pol\xEDtica de privacidade inv\xE1lida.");
      }
      if (body.agentAssignments) {
        if (typeof body.agentAssignments !== "object") {
          return badRequest(res, "agentAssignments inv\xE1lido.");
        }
        for (const [role, value] of Object.entries(body.agentAssignments)) {
          if (!isAIAgentRole(role) || !(value === "auto" || isAIProviderId(value))) {
            return badRequest(res, `Atribui\xE7\xE3o inv\xE1lida para o agente ${role}.`);
          }
        }
      }
      if (body.routingRules) {
        if (typeof body.routingRules !== "object") {
          return badRequest(res, "routingRules inv\xE1lido.");
        }
        for (const [category, list] of Object.entries(body.routingRules)) {
          if (!AI_TASK_CATEGORIES.includes(category)) {
            return badRequest(res, `Categoria desconhecida: ${category}.`);
          }
          if (!hasOnlyValidProviders(list)) {
            return badRequest(res, `Regra inv\xE1lida para ${category}.`);
          }
        }
      }
      const config = service.updateConfig(body);
      res.json({ ok: true, config });
    })
  );
  router.get(
    "/capabilities",
    wrap((_req, res) => {
      res.json({ ok: true, capabilities: service.getCapabilities() });
    })
  );
  router.get(
    "/usage",
    wrap((_req, res) => {
      res.json({ ok: true, usage: service.getUsage() });
    })
  );
  router.get(
    "/status",
    wrap((_req, res) => {
      const config = service.getConfig();
      const providers = service.listProviders();
      res.json({
        ok: true,
        mode: config.mode,
        defaultProvider: config.defaultProvider,
        sharingPolicy: config.sharingPolicy,
        allowFallback: config.allowFallback,
        configuredProviders: providers.filter((p) => p.configured).map((p) => p.id),
        agentAssignments: config.agentAssignments
      });
    })
  );
  router.post(
    "/execute",
    limiter,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      if (!requirePrompt(res, body.prompt)) return;
      if (body.provider && !isAIProviderId(body.provider)) {
        return badRequest(res, "Provedor inv\xE1lido.");
      }
      if (body.providers && !hasOnlyValidProviders(body.providers)) {
        return badRequest(res, "Lista de provedores inv\xE1lida.");
      }
      const result = await service.execute(body);
      res.json({ ok: true, result });
    })
  );
  router.post(
    "/compare",
    limiter,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const providers = Array.isArray(body.providers) ? body.providers : [];
      if (!hasOnlyValidProviders(providers)) {
        return badRequest(res, "Lista de provedores inv\xE1lida.");
      }
      const prompt = requirePrompt(res, body.prompt, "Informe uma pergunta para comparar.");
      if (!prompt) return;
      const comparison = await service.compare({
        prompt,
        providers,
        systemInstruction: typeof body.systemInstruction === "string" ? body.systemInstruction : void 0,
        allowExternalSharing: body.allowExternalSharing === true
      });
      res.json({ ok: true, comparison });
    })
  );
  router.post(
    "/routing-preview",
    wrap((req, res) => {
      const body = req.body ?? {};
      if (!requirePrompt(res, body.prompt)) return;
      const routing = service.getRoutingPreview(body);
      res.json({ ok: true, routing });
    })
  );
  router.use((err, _req, res, _next) => {
    sendAiError(res, err);
  });
  return router;
}

// src/utils/sqlErrorFormatter.ts
var DEFAULT_SQL_ERROR_MESSAGE = "N\xE3o foi poss\xEDvel executar a consulta SQL.";
var SQL_CAPTURE_ERROR_RULES = [
  {
    // Tabela ou view inexistente
    patterns: [
      /(?:relation|table)\s+"([^"]+)"\s+does not exist/i,
      /no such table:\s*([a-zA-Z0-9_."'-]+)/i
    ],
    fallbackPattern: /UndefinedTable/i,
    stripCaptureQuotes: true,
    format: (name) => {
      if (!name) {
        return "A tabela informada n\xE3o foi encontrada neste banco de dados. Verifique o nome e consulte o painel de esquema ao lado.";
      }
      const schemaTip = name.includes(".") ? "" : ` (ou informe o schema, como public.${name})`;
      return `A tabela "${name}" n\xE3o foi encontrada neste banco de dados. Verifique se o nome est\xE1 correto${schemaTip} e consulte o painel de esquema ao lado.`;
    }
  },
  {
    // Coluna inexistente
    patterns: [
      /column\s+(?:[a-zA-Z0-9_]+\.)?"?([^"\s]+)"?\s+does not exist/i,
      /no such column:\s*([a-zA-Z0-9_."'-]+)/i
    ],
    fallbackPattern: /UndefinedColumn/i,
    stripCaptureQuotes: true,
    format: (col) => col ? `A coluna "${col}" n\xE3o existe na tabela consultada. Confira os nomes das colunas dispon\xEDveis no painel de esquema.` : "Uma das colunas informadas n\xE3o existe na tabela consultada. Confira o esquema dispon\xEDvel."
  },
  {
    // Coluna ambígua
    patterns: [
      /column reference\s+"([^"]+)"\s+is ambiguous/i,
      /ambiguous column name:\s*([a-zA-Z0-9_."]+)/i
    ],
    fallbackPattern: /AmbiguousColumn/i,
    stripCaptureQuotes: true,
    format: (col) => `A coluna ${col ? `"${col}" ` : ""}existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).`
  },
  {
    // Erro de sintaxe
    patterns: [/syntax error at or near\s+"([^"]+)"/i],
    fallbackPattern: /SyntaxError|\bsyntax error\b/i,
    stripCaptureQuotes: false,
    format: (near) => near ? `Erro de sintaxe SQL pr\xF3ximo a "${near}". Revise v\xEDrgulas, aspas, par\xEAnteses e palavras-chave.` : "H\xE1 um erro de sintaxe na consulta SQL. Revise v\xEDrgulas, aspas, par\xEAnteses e palavras-chave."
  }
];
var SQL_STATIC_ERROR_RULES = [
  {
    pattern: /GroupingError|must appear in the GROUP BY clause/i,
    message: "As colunas selecionadas fora de fun\xE7\xF5es de agrega\xE7\xE3o (SUM, COUNT, AVG, MAX, MIN) precisam ser inclu\xEDdas na cl\xE1usula GROUP BY."
  },
  {
    pattern: /InsufficientPrivilege|permission denied/i,
    message: "Permiss\xE3o insuficiente para acessar esta tabela ou executar esta opera\xE7\xE3o no banco de dados."
  },
  {
    pattern: /QueryCanceled|statement timeout|canceling statement/i,
    message: "A consulta excedeu o tempo limite permitido. Tente adicionar filtros (WHERE) ou reduzir o LIMIT."
  },
  {
    pattern: /DivisionByZero|division by zero/i,
    message: "A consulta tentou realizar uma divis\xE3o por zero. Use NULLIF(divisor, 0) para proteger o c\xE1lculo."
  },
  {
    pattern: /InvalidTextRepresentation|invalid input syntax for type/i,
    message: "Um valor informado n\xE3o \xE9 compat\xEDvel com o tipo de dado da coluna (por exemplo, texto em um campo num\xE9rico ou data inv\xE1lida)."
  },
  {
    pattern: /UndefinedFunction|function .* does not exist/i,
    message: "A fun\xE7\xE3o SQL utilizada n\xE3o existe ou foi chamada com tipos de argumento incompat\xEDveis."
  },
  {
    pattern: /password authentication failed|authentication failed/i,
    message: "N\xE3o foi poss\xEDvel autenticar no banco de dados. Confira o usu\xE1rio e a senha da conex\xE3o."
  },
  {
    pattern: /could not connect to server|connection refused|timeout expired|server closed the connection/i,
    message: "N\xE3o foi poss\xEDvel conectar ao servidor do banco de dados. Verifique o host, a porta e se o servi\xE7o est\xE1 acess\xEDvel."
  },
  {
    pattern: /database .* does not exist/i,
    message: "O banco de dados informado n\xE3o foi encontrado no servidor. Verifique o nome da base na configura\xE7\xE3o."
  }
];
var TECHNICAL_TRACE_CLEANUP_RULES = [
  [/(postgres(?:ql)?:\/\/[^:/@\s]+):([^@\s]+)@/gi, "$1:***@"],
  [/\[SQL:[\s\S]*?\]/gi, ""],
  [/\[parameters:[\s\S]*?\]/gi, ""],
  [/\(Background on this error at:\s*https?:\/\/[^)]+\)/gi, ""],
  [/^\([a-zA-Z0-9_.]+\)\s*/, ""],
  [/\s+/g, " "]
];
function stripQuotes(value) {
  return value.replace(/^["']|["']$/g, "");
}
function matchFirstCapture(raw, patterns) {
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match) return match[1] ?? "";
  }
  return null;
}
function cleanupTechnicalTrace(raw) {
  return TECHNICAL_TRACE_CLEANUP_RULES.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    raw
  ).trim();
}
function formatFriendlySqlError(rawMessage) {
  const raw = String(rawMessage ?? "").trim();
  if (!raw) return DEFAULT_SQL_ERROR_MESSAGE;
  for (const rule of SQL_CAPTURE_ERROR_RULES) {
    const matched = matchFirstCapture(raw, rule.patterns);
    if (matched !== null || rule.fallbackPattern?.test(raw)) {
      const value = matched ?? "";
      return rule.format(rule.stripCaptureQuotes ? stripQuotes(value) : value);
    }
  }
  for (const rule of SQL_STATIC_ERROR_RULES) {
    if (rule.pattern.test(raw)) return rule.message;
  }
  return cleanupTechnicalTrace(raw) || DEFAULT_SQL_ERROR_MESSAGE;
}

// server/pythonWorkerPool.ts
import { spawn } from "node:child_process";
var PythonWorkerPool = class {
  constructor(pythonPath, env) {
    this.pythonPath = pythonPath;
    this.env = env;
    this.pools = /* @__PURE__ */ new Map();
  }
  register(key, scriptPath, options = {}) {
    if (this.pools.has(key)) return;
    this.pools.set(key, {
      scriptPath,
      args: options.args ?? ["--worker"],
      maxWorkers: Math.max(1, options.maxWorkers ?? 2),
      slots: [],
      queue: []
    });
  }
  call(key, payload, timeoutMs, timeoutMessage = "A opera\xE7\xE3o Python excedeu o tempo limite.") {
    const pool = this.pools.get(key);
    if (!pool) return Promise.reject(new Error(`Worker Python n\xE3o registrado: ${key}`));
    return new Promise((resolve, reject) => {
      pool.queue.push({
        payload,
        resolve,
        reject,
        timer: null,
        timeoutMs,
        timeoutMessage
      });
      this.pump(pool);
    });
  }
  prewarm(key, count = 1) {
    const pool = this.pools.get(key);
    if (!pool) return;
    const target = Math.min(pool.maxWorkers, Math.max(1, count));
    while (pool.slots.length < target) {
      this.spawnSlot(pool);
    }
  }
  shutdown() {
    for (const pool of this.pools.values()) {
      for (const task of pool.queue.splice(0)) {
        if (task.timer) clearTimeout(task.timer);
        task.reject(new Error("Servidor encerrando workers Python."));
      }
      for (const slot of pool.slots.splice(0)) {
        slot.dead = true;
        if (slot.current) {
          if (slot.current.timer) clearTimeout(slot.current.timer);
          slot.current.reject(new Error("Servidor encerrando workers Python."));
          slot.current = null;
        }
        try {
          slot.child.kill("SIGKILL");
        } catch {
        }
      }
    }
  }
  spawnSlot(pool) {
    const child = spawn(this.pythonPath, [pool.scriptPath, ...pool.args], {
      env: this.env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const slot = {
      child,
      buffer: "",
      stderr: "",
      current: null,
      dead: false
    };
    pool.slots.push(slot);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      slot.buffer += chunk;
      let newlineIndex = slot.buffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = slot.buffer.slice(0, newlineIndex).trim();
        slot.buffer = slot.buffer.slice(newlineIndex + 1);
        if (line) this.handleResponse(pool, slot, line);
        newlineIndex = slot.buffer.indexOf("\n");
      }
      if (slot.buffer.length > 32 * 1024 * 1024) {
        this.killSlot(pool, slot, new Error("Resposta do worker Python excedeu o limite permitido."));
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      slot.stderr = (slot.stderr + chunk).slice(-8e3);
    });
    child.on("error", (err) => {
      this.killSlot(pool, slot, new Error(`Falha ao iniciar worker Python: ${err.message}`));
    });
    child.on("exit", () => {
      this.removeSlot(pool, slot);
      if (slot.current) {
        const task = slot.current;
        slot.current = null;
        if (task.timer) clearTimeout(task.timer);
        task.reject(new Error(this.errorMessageFromStderr(slot.stderr, "Worker Python encerrou inesperadamente.")));
      }
      this.pump(pool);
    });
    return slot;
  }
  pump(pool) {
    while (pool.queue.length > 0) {
      let slot = pool.slots.find((candidate) => !candidate.dead && !candidate.current);
      if (!slot && pool.slots.length < pool.maxWorkers) {
        slot = this.spawnSlot(pool);
      }
      if (!slot) return;
      const task = pool.queue.shift();
      this.dispatch(pool, slot, task);
    }
  }
  dispatch(pool, slot, task) {
    slot.current = task;
    slot.stderr = "";
    task.timer = setTimeout(() => {
      if (slot.current !== task) return;
      slot.current = null;
      task.reject(new Error(task.timeoutMessage));
      this.killSlot(pool, slot, null);
      this.pump(pool);
    }, task.timeoutMs);
    try {
      slot.child.stdin.write(`${JSON.stringify(task.payload)}
`, (err) => {
        if (err && slot.current === task) {
          slot.current = null;
          if (task.timer) clearTimeout(task.timer);
          task.reject(new Error(`Falha ao enviar requisi\xE7\xE3o ao worker Python: ${err.message}`));
          this.killSlot(pool, slot, null);
          this.pump(pool);
        }
      });
    } catch (err) {
      slot.current = null;
      if (task.timer) clearTimeout(task.timer);
      task.reject(err instanceof Error ? err : new Error("Falha ao enviar requisi\xE7\xE3o ao worker Python."));
      this.killSlot(pool, slot, null);
      this.pump(pool);
    }
  }
  handleResponse(pool, slot, line) {
    const task = slot.current;
    if (!task) return;
    slot.current = null;
    if (task.timer) clearTimeout(task.timer);
    try {
      task.resolve(JSON.parse(line));
    } catch {
      task.reject(new Error("Resposta inv\xE1lida do worker Python."));
    }
    this.pump(pool);
  }
  killSlot(pool, slot, error) {
    this.removeSlot(pool, slot);
    slot.dead = true;
    if (slot.current) {
      const task = slot.current;
      slot.current = null;
      if (task.timer) clearTimeout(task.timer);
      task.reject(error ?? new Error("Worker Python encerrado."));
    }
    try {
      slot.child.kill("SIGKILL");
    } catch {
    }
  }
  removeSlot(pool, slot) {
    const idx = pool.slots.indexOf(slot);
    if (idx !== -1) pool.slots.splice(idx, 1);
  }
  errorMessageFromStderr(stderr, fallback) {
    return parsePythonStderr(stderr, fallback);
  }
};

// server/resultCache.ts
import fs6 from "node:fs";
import path6 from "node:path";
import { DatabaseSync } from "node:sqlite";
var SqliteResultCache = class {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.failed = false;
    this.writes = 0;
  }
  ensureDb() {
    if (this.db) return this.db;
    if (this.failed) return null;
    try {
      fs6.mkdirSync(path6.dirname(this.dbPath), { recursive: true });
      const db = new DatabaseSync(this.dbPath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS result_cache (
          cache_key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_result_cache_expires ON result_cache(expires_at);
      `);
      this.db = db;
      this.prune();
      return db;
    } catch (err) {
      this.failed = true;
      console.warn("[cache] SQLite indispon\xEDvel; operando sem cache persistente:", err);
      return null;
    }
  }
  get(key) {
    const db = this.ensureDb();
    if (!db) return null;
    try {
      const row = db.prepare("SELECT value_json, expires_at FROM result_cache WHERE cache_key = ?").get(key);
      if (!row) return null;
      if (Number(row.expires_at) <= Date.now()) {
        db.prepare("DELETE FROM result_cache WHERE cache_key = ?").run(key);
        return null;
      }
      return JSON.parse(String(row.value_json));
    } catch {
      return null;
    }
  }
  set(key, value, ttlMs) {
    const db = this.ensureDb();
    if (!db) return;
    try {
      const now = Date.now();
      db.prepare(
        `INSERT INTO result_cache (cache_key, value_json, expires_at, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           value_json = excluded.value_json,
           expires_at = excluded.expires_at,
           created_at = excluded.created_at`
      ).run(key, JSON.stringify(value), now + ttlMs, now);
      this.writes += 1;
      if (this.writes % 100 === 0) this.prune();
    } catch (err) {
      console.warn("[cache] Falha ao gravar cache SQLite:", err);
    }
  }
  prune() {
    if (!this.db) return;
    try {
      this.db.prepare("DELETE FROM result_cache WHERE expires_at <= ?").run(Date.now());
    } catch {
    }
  }
  close() {
    try {
      this.db?.close();
    } catch {
    }
    this.db = null;
  }
};
function stableCacheStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableCacheStringify).join(",")}]`;
  const obj = value;
  return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${stableCacheStringify(obj[key])}`).join(",")}}`;
}

// server/persistence/index.ts
import path9 from "node:path";
import fs10 from "node:fs";

// server/persistence/fileMetadataStore.ts
import fs8 from "node:fs/promises";
import path7 from "node:path";

// server/persistence/fsHealth.ts
import fs7 from "node:fs/promises";
async function checkDirectoryHealth(rootDir, backend) {
  try {
    await fs7.mkdir(rootDir, { recursive: true });
    await fs7.access(rootDir);
    return { ok: true, backend, detail: rootDir };
  } catch (err) {
    return {
      ok: false,
      backend,
      detail: err instanceof Error ? err.message : "Diret\xF3rio inacess\xEDvel."
    };
  }
}

// server/persistence/fileMetadataStore.ts
var FileMetadataStore = class {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.backend = "file";
  }
  recordPath(workspaceId, namespace, id) {
    const ws = assertSafeSegment(workspaceId, "workspace");
    const ns = assertSafeSegment(namespace, "namespace");
    const recordId = assertSafeSegment(id, "registro");
    return path7.join(this.rootDir, ws, ns, `${recordId}.json`);
  }
  async get(namespace, id, workspaceId = DEFAULT_WORKSPACE_ID) {
    try {
      const raw = await fs8.readFile(this.recordPath(workspaceId, namespace, id), "utf-8");
      return JSON.parse(raw);
    } catch (err) {
      if (err.code === "ENOENT") return null;
      throw err;
    }
  }
  async set(namespace, id, payload, workspaceId = DEFAULT_WORKSPACE_ID) {
    const target = this.recordPath(workspaceId, namespace, id);
    await fs8.mkdir(path7.dirname(target), { recursive: true });
    const existing = await this.get(namespace, id, workspaceId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      workspaceId,
      namespace,
      id,
      payload,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs8.writeFile(tmp, JSON.stringify(record, null, 2), "utf-8");
    await fs8.rename(tmp, target);
    return record;
  }
  async list(namespace, workspaceId = DEFAULT_WORKSPACE_ID) {
    const ws = assertSafeSegment(workspaceId, "workspace");
    const ns = assertSafeSegment(namespace, "namespace");
    const dir = path7.join(this.rootDir, ws, ns);
    let files;
    try {
      files = await fs8.readdir(dir);
    } catch (err) {
      if (err.code === "ENOENT") return [];
      throw err;
    }
    const records = [];
    for (const file of files.filter((name) => name.endsWith(".json"))) {
      const id = file.slice(0, -".json".length);
      const record = await this.get(namespace, id, workspaceId);
      if (record) records.push(record);
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async delete(namespace, id, workspaceId = DEFAULT_WORKSPACE_ID) {
    try {
      await fs8.unlink(this.recordPath(workspaceId, namespace, id));
      return true;
    } catch (err) {
      if (err.code === "ENOENT") return false;
      throw err;
    }
  }
  async healthCheck() {
    return checkDirectoryHealth(this.rootDir, this.backend);
  }
  async close() {
  }
};

// server/persistence/postgresMetadataStore.ts
import { Pool } from "pg";

// server/persistence/migrations.ts
var MIGRATIONS = [
  {
    id: "001_app_records",
    sql: `
      CREATE TABLE IF NOT EXISTS app_records (
        workspace_id TEXT NOT NULL,
        namespace    TEXT NOT NULL,
        record_id    TEXT NOT NULL,
        payload      JSONB NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (workspace_id, namespace, record_id)
      );
      CREATE INDEX IF NOT EXISTS app_records_lookup
        ON app_records (workspace_id, namespace, updated_at DESC);
    `
  },
  {
    id: "002_audit_log",
    sql: `
      CREATE TABLE IF NOT EXISTS audit_log (
        id           BIGSERIAL PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        actor        TEXT NOT NULL,
        action       TEXT NOT NULL,
        resource     TEXT NOT NULL,
        metadata     JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS audit_log_workspace_idx
        ON audit_log (workspace_id, created_at DESC);
    `
  }
];
async function runMigrations(db, migrations = MIGRATIONS) {
  await db.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
  );
  const appliedResult = await db.query("SELECT id FROM schema_migrations");
  const applied = new Set(appliedResult.rows.map((row) => row.id));
  const appliedNow = [];
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    await db.query("BEGIN");
    try {
      await db.query(migration.sql);
      await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [migration.id]);
      await db.query("COMMIT");
      appliedNow.push(migration.id);
    } catch (err) {
      await db.query("ROLLBACK");
      throw err;
    }
  }
  return appliedNow;
}

// server/persistence/postgresMetadataStore.ts
function mapRow(row) {
  return {
    workspaceId: row.workspace_id,
    namespace: row.namespace,
    id: row.record_id,
    payload: row.payload,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}
var PostgresMetadataStore = class {
  constructor(connectionString, options = {}) {
    this.backend = "postgresql";
    this.initialized = null;
    this.ownsPool = !options.pool;
    this.pool = options.pool ?? new Pool({
      connectionString,
      max: options.max ?? 5,
      ssl: options.ssl ? {
        rejectUnauthorized: options.sslRejectUnauthorized ?? true,
        ...options.sslCa ? { ca: options.sslCa } : {}
      } : void 0
    });
  }
  ensureInitialized() {
    if (!this.initialized) {
      this.initialized = runMigrations(this.pool).then(() => void 0);
    }
    return this.initialized;
  }
  validate(namespace, id, workspaceId) {
    assertSafeSegment(workspaceId, "workspace");
    assertSafeSegment(namespace, "namespace");
    assertSafeSegment(id, "registro");
  }
  async get(namespace, id, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query(
      `SELECT workspace_id, namespace, record_id, payload, created_at, updated_at
         FROM app_records
        WHERE workspace_id = $1 AND namespace = $2 AND record_id = $3`,
      [workspaceId, namespace, id]
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }
  async set(namespace, id, payload, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query(
      `INSERT INTO app_records (workspace_id, namespace, record_id, payload)
            VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (workspace_id, namespace, record_id)
       DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()
         RETURNING workspace_id, namespace, record_id, payload, created_at, updated_at`,
      [workspaceId, namespace, id, JSON.stringify(payload)]
    );
    return mapRow(result.rows[0]);
  }
  async list(namespace, workspaceId = DEFAULT_WORKSPACE_ID) {
    assertSafeSegment(workspaceId, "workspace");
    assertSafeSegment(namespace, "namespace");
    await this.ensureInitialized();
    const result = await this.pool.query(
      `SELECT workspace_id, namespace, record_id, payload, created_at, updated_at
         FROM app_records
        WHERE workspace_id = $1 AND namespace = $2
        ORDER BY updated_at DESC`,
      [workspaceId, namespace]
    );
    return result.rows.map((row) => mapRow(row));
  }
  async delete(namespace, id, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.validate(namespace, id, workspaceId);
    await this.ensureInitialized();
    const result = await this.pool.query(
      "DELETE FROM app_records WHERE workspace_id = $1 AND namespace = $2 AND record_id = $3",
      [workspaceId, namespace, id]
    );
    return (result.rowCount ?? 0) > 0;
  }
  async healthCheck() {
    try {
      await this.ensureInitialized();
      await this.pool.query("SELECT 1");
      return { ok: true, backend: this.backend };
    } catch (err) {
      return {
        ok: false,
        backend: this.backend,
        detail: err instanceof Error ? err.message : "Falha ao conectar ao PostgreSQL."
      };
    }
  }
  async close() {
    if (this.ownsPool) await this.pool.end();
  }
};

// server/persistence/objectStorage.ts
import fs9 from "node:fs/promises";
import path8 from "node:path";
var LocalObjectStorage = class {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.backend = "local_fs";
  }
  objectPath(key) {
    const safeKey = assertSafeObjectKey(key);
    const target = path8.resolve(this.rootDir, safeKey);
    const root = path8.resolve(this.rootDir);
    if (!target.startsWith(root + path8.sep)) {
      throw new Error("Acesso negado ao objeto.");
    }
    return target;
  }
  async put(key, data) {
    const target = this.objectPath(key);
    await fs9.mkdir(path8.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs9.writeFile(tmp, data);
    await fs9.rename(tmp, target);
  }
  async get(key) {
    try {
      return await fs9.readFile(this.objectPath(key));
    } catch (err) {
      if (err.code === "ENOENT") return null;
      throw err;
    }
  }
  async delete(key) {
    try {
      await fs9.unlink(this.objectPath(key));
      return true;
    } catch (err) {
      if (err.code === "ENOENT") return false;
      throw err;
    }
  }
  async list(prefix = "") {
    const root = path8.resolve(this.rootDir);
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
    const start = cleanPrefix ? path8.resolve(root, assertSafeObjectKey(cleanPrefix)) : root;
    if (!start.startsWith(root)) throw new Error("Acesso negado ao prefixo de objetos.");
    const found = [];
    const walk = async (dir) => {
      let entries;
      try {
        entries = await fs9.readdir(dir, { withFileTypes: true });
      } catch (err) {
        if (err.code === "ENOENT") return;
        throw err;
      }
      for (const entry of entries) {
        const full = path8.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else found.push(path8.relative(root, full).split(path8.sep).join("/"));
      }
    };
    await walk(start);
    const filter = cleanPrefix ? `${cleanPrefix}/` : "";
    return found.filter((key) => key.startsWith(filter)).sort();
  }
  async healthCheck() {
    return checkDirectoryHealth(this.rootDir, this.backend);
  }
};
var SupabaseObjectStorage = class {
  constructor(config, fetchImpl = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.backend = "supabase_storage";
  }
  baseUrl() {
    return this.config.url.replace(/\/$/, "");
  }
  objectUrl(key) {
    const encoded = assertSafeObjectKey(key).split("/").map((segment) => encodeURIComponent(segment)).join("/");
    return `${this.baseUrl()}/storage/v1/object/${encodeURIComponent(this.config.bucket)}/${encoded}`;
  }
  headers(extra = {}) {
    return {
      apikey: this.config.serviceRoleKey,
      Authorization: `Bearer ${this.config.serviceRoleKey}`,
      ...extra
    };
  }
  async put(key, data, contentType = "application/octet-stream") {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: "POST",
      headers: this.headers({ "Content-Type": contentType, "x-upsert": "true" }),
      body: new Uint8Array(data)
    });
    if (!res.ok) {
      throw new Error(`Falha ao enviar objeto ao Supabase Storage (HTTP ${res.status}).`);
    }
  }
  async get(key) {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: "GET",
      headers: this.headers()
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Falha ao ler objeto do Supabase Storage (HTTP ${res.status}).`);
    }
    return Buffer.from(await res.arrayBuffer());
  }
  async delete(key) {
    const res = await this.fetchImpl(this.objectUrl(key), {
      method: "DELETE",
      headers: this.headers()
    });
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new Error(`Falha ao remover objeto do Supabase Storage (HTTP ${res.status}).`);
    }
    return true;
  }
  async list(prefix = "") {
    const clean = prefix.replace(/^\/+|\/+$/g, "");
    if (clean) assertSafeObjectKey(clean);
    const found = [];
    const visit = async (folder) => {
      let offset = 0;
      for (; ; ) {
        const res = await this.fetchImpl(
          `${this.baseUrl()}/storage/v1/object/list/${encodeURIComponent(this.config.bucket)}`,
          {
            method: "POST",
            headers: this.headers({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              prefix: folder ? `${folder}/` : "",
              limit: 100,
              offset,
              sortBy: { column: "name", order: "asc" }
            })
          }
        );
        if (!res.ok) {
          throw new Error(`Falha ao listar objetos no Supabase Storage (HTTP ${res.status}).`);
        }
        const items = await res.json();
        for (const item of items) {
          const full = folder ? `${folder}/${item.name}` : item.name;
          if (item.id === null) await visit(full);
          else found.push(full);
        }
        if (items.length < 100) break;
        offset += 100;
      }
    };
    await visit(clean);
    return found.sort();
  }
  async healthCheck() {
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl()}/storage/v1/bucket/${encodeURIComponent(this.config.bucket)}`,
        { method: "GET", headers: this.headers() }
      );
      if (!res.ok) {
        return {
          ok: false,
          backend: this.backend,
          detail: `Bucket inacess\xEDvel (HTTP ${res.status}).`
        };
      }
      return { ok: true, backend: this.backend, detail: this.config.bucket };
    } catch (err) {
      return {
        ok: false,
        backend: this.backend,
        detail: err instanceof Error ? err.message : "Falha de rede."
      };
    }
  }
};

// server/persistence/index.ts
function readSslCa(value) {
  const raw = value?.trim();
  if (!raw) return void 0;
  if (raw.includes("-----BEGIN CERTIFICATE-----")) return raw;
  try {
    return fs10.readFileSync(raw, "utf-8");
  } catch {
    return void 0;
  }
}
function createPersistenceFromEnv(env = process.env) {
  const localRoot = env.DATA_LOCAL_ROOT?.trim() || path9.resolve(process.cwd(), "data");
  const databaseUrl = (env.SUPABASE_DB_URL || env.DATABASE_URL || "").trim();
  const supabaseUrl = (env.SUPABASE_URL || "").trim();
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const bucket = (env.SUPABASE_STORAGE_BUCKET || "data-ai-agent").trim();
  if (databaseUrl) {
    const sslCa = readSslCa(env.DATABASE_SSL_CA);
    const metadata = new PostgresMetadataStore(databaseUrl, {
      ssl: env.DATABASE_SSL === "true",
      sslRejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
      sslCa
    });
    const objects = supabaseUrl && serviceRoleKey ? new SupabaseObjectStorage({ url: supabaseUrl, serviceRoleKey, bucket }) : new LocalObjectStorage(path9.join(localRoot, "objects"));
    return {
      mode: supabaseUrl && serviceRoleKey ? "supabase" : "postgres",
      metadata,
      objects
    };
  }
  return {
    mode: "local",
    metadata: new FileMetadataStore(path9.join(localRoot, "metadata")),
    objects: new LocalObjectStorage(path9.join(localRoot, "objects"))
  };
}

// server/semantic/metricStore.ts
import crypto4 from "node:crypto";
var NAMESPACE = "metric_definitions";
var MAX_VERSIONS = 50;
var MAX_NAME = 120;
var MAX_FORMULA = 4e3;
function normalize(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function sanitizeTextList(values, max, maxLen) {
  if (!Array.isArray(values)) return [];
  return values.filter((v) => typeof v === "string").map((v) => v.trim()).filter((v) => v.length > 0 && v.length <= maxLen).slice(0, max);
}
function currentMetricVersion(record) {
  return record.versions.find((v) => v.version === record.currentVersion) ?? record.versions.at(-1) ?? null;
}
function sanitizeMetricInput(raw) {
  const body = raw && typeof raw === "object" ? raw : {};
  const name = typeof body.name === "string" ? body.name.trim().slice(0, MAX_NAME) : "";
  const formula = typeof body.formula === "string" ? body.formula.trim().slice(0, MAX_FORMULA) : "";
  if (!name) throw new Error("Informe o nome da m\xE9trica.");
  if (!formula) throw new Error("Informe a f\xF3rmula SQL da m\xE9trica.");
  return {
    name,
    formula,
    description: typeof body.description === "string" ? body.description.trim().slice(0, 1e3) : void 0,
    aliases: sanitizeTextList(body.aliases, 20, MAX_NAME),
    timeGranularity: typeof body.timeGranularity === "string" ? body.timeGranularity.trim().slice(0, 40) : void 0,
    defaultFilters: typeof body.defaultFilters === "string" ? body.defaultFilters.trim().slice(0, 1e3) : void 0,
    sourceDatasetName: typeof body.sourceDatasetName === "string" ? body.sourceDatasetName.trim().slice(0, 200) : void 0
  };
}
var MetricStore = class {
  constructor(store, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.store = store;
    this.workspaceId = workspaceId;
  }
  async list(includeArchived = false) {
    const records = await this.store.list(NAMESPACE, this.workspaceId);
    return records.map((r) => r.payload).filter((r) => r && r.workspaceId === this.workspaceId && (includeArchived || !r.archived)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id) {
    const record = await this.store.get(NAMESPACE, id, this.workspaceId);
    return record?.payload && record.payload.workspaceId === this.workspaceId ? record.payload : null;
  }
  async ensureUnique(input, ignoreId) {
    const existing = await this.list(true);
    const terms = [input.name, ...input.aliases || []].map(normalize);
    for (const record of existing) {
      if (record.id === ignoreId) continue;
      const version = currentMetricVersion(record);
      const otherTerms = [record.name, ...record.aliases || [], ...version?.aliases || []].map(normalize);
      if (terms.some((t) => otherTerms.includes(t))) {
        throw new Error(`J\xE1 existe uma m\xE9trica com o nome/alias "${input.name}" neste workspace.`);
      }
    }
  }
  async create(input, actor, validation) {
    await this.ensureUnique(input);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `met_${crypto4.randomBytes(8).toString("hex")}`,
      workspaceId: this.workspaceId,
      name: input.name,
      aliases: input.aliases || [],
      archived: false,
      createdAt: now,
      updatedAt: now,
      currentVersion: 1,
      versions: [
        {
          ...input,
          version: 1,
          createdAt: now,
          createdBy: actor,
          validation
        }
      ]
    };
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }
  async update(id, input, actor, validation) {
    const record = await this.get(id);
    if (!record) throw new Error("M\xE9trica n\xE3o encontrada.");
    if (record.archived) throw new Error("M\xE9trica arquivada n\xE3o pode ser editada; crie uma nova.");
    await this.ensureUnique(input, id);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const version = record.currentVersion + 1;
    record.versions = [
      ...record.versions,
      { ...input, version, createdAt: now, createdBy: actor, validation }
    ].slice(-MAX_VERSIONS);
    record.currentVersion = version;
    record.name = input.name;
    record.aliases = input.aliases || [];
    record.updatedAt = now;
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }
  async archive(id) {
    const record = await this.get(id);
    if (!record) throw new Error("M\xE9trica n\xE3o encontrada.");
    record.archived = true;
    record.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }
  /**
   * Métricas citadas no texto (nome ou alias, respeitando limites de palavra),
   * ordenadas pelo termo mais longo para evitar casamentos parciais.
   */
  async matches(text) {
    const normalizedText = normalize(text);
    if (!normalizedText) return [];
    const records = await this.list(false);
    const found = [];
    for (const record of records) {
      const version = currentMetricVersion(record);
      if (!version) continue;
      const terms = [record.name, ...record.aliases || [], ...version.aliases || []];
      let matchedTerm = null;
      for (const term of terms) {
        const normalizedTerm = normalize(term);
        if (normalizedTerm.length < 2) continue;
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(normalizedTerm)}(?![\\p{L}\\p{N}])`, "u");
        if (re.test(normalizedText)) {
          matchedTerm = term;
          break;
        }
      }
      if (matchedTerm) {
        found.push({
          id: record.id,
          name: record.name,
          matchedTerm,
          formula: version.formula,
          version: version.version,
          timeGranularity: version.timeGranularity,
          defaultFilters: version.defaultFilters
        });
      }
    }
    return found.sort((a, b) => b.matchedTerm.length - a.matchedTerm.length);
  }
};

// server/semantic/correctionMemory.ts
import crypto5 from "node:crypto";
var NAMESPACE2 = "sql_corrections";
var MAX_STORED = 200;
var MIN_SIMILARITY = 0.15;
var MAX_QUESTION = 2e3;
var MAX_SQL = 4e3;
var MAX_NOTES = 1e3;
var STOPWORDS = /* @__PURE__ */ new Set([
  "a",
  "o",
  "as",
  "os",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "por",
  "para",
  "com",
  "sem",
  "que",
  "qual",
  "quais",
  "quanto",
  "quantos",
  "quanta",
  "quantas",
  "e",
  "ou",
  "um",
  "uma",
  "uns",
  "umas",
  "foi",
  "foram",
  "ser",
  "sao",
  "seja",
  "como",
  "onde",
  "quando",
  "mostre",
  "mostrar",
  "exiba",
  "exibir",
  "lista",
  "listar",
  "me",
  "minha",
  "meu",
  "favor",
  "sobre",
  "total",
  "dados",
  "the",
  "of",
  "and",
  "por",
  "cada",
  "entre",
  "mais"
]);
function normalizeText(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function tokenize(value) {
  return normalizeText(value).split(/[^a-z0-9_]+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}
function termFrequencyVector(tokens, idf) {
  const counts = /* @__PURE__ */ new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const out = /* @__PURE__ */ new Map();
  const len = tokens.length || 1;
  for (const [term, count] of counts) out.set(term, count / len * idf(term));
  return out;
}
function cosine(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [term, value] of a) {
    dot += value * (b.get(term) ?? 0);
    normA += value * value;
  }
  for (const value of b.values()) normB += value * value;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
function questionSimilarities(query, documents) {
  if (documents.length === 0) return [];
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return documents.map(() => 0);
  const docTokens = documents.map(tokenize);
  const vocabulary = /* @__PURE__ */ new Set([...queryTokens, ...docTokens.flat()]);
  const total = documents.length + 1;
  const documentFrequency = /* @__PURE__ */ new Map();
  for (const term of vocabulary) {
    let count = queryTokens.includes(term) ? 1 : 0;
    for (const tokens of docTokens) if (tokens.includes(term)) count++;
    documentFrequency.set(term, count);
  }
  const idf = (term) => Math.log((1 + total) / (1 + (documentFrequency.get(term) ?? 0))) + 1;
  const queryVector = termFrequencyVector(queryTokens, idf);
  return docTokens.map((tokens) => cosine(queryVector, termFrequencyVector(tokens, idf)));
}
function sanitizeCorrectionInput(raw) {
  const body = raw && typeof raw === "object" ? raw : {};
  const question = typeof body.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";
  const correctedSql = typeof body.correctedSql === "string" ? body.correctedSql.trim().slice(0, MAX_SQL) : "";
  if (!question) throw new Error("Informe a pergunta original da corre\xE7\xE3o.");
  if (!correctedSql) throw new Error("Informe o SQL corrigido.");
  return {
    question,
    correctedSql,
    schemaColumns: Array.isArray(body.schemaColumns) ? body.schemaColumns.filter((c) => typeof c === "string").map((c) => c.slice(0, 120)).slice(0, 200) : [],
    datasetName: typeof body.datasetName === "string" ? body.datasetName.trim().slice(0, 200) : void 0,
    notes: typeof body.notes === "string" ? body.notes.trim().slice(0, MAX_NOTES) : void 0,
    sourceChatId: typeof body.sourceChatId === "string" ? body.sourceChatId.slice(0, 120) : void 0,
    sourceMessageId: typeof body.sourceMessageId === "string" ? body.sourceMessageId.slice(0, 120) : void 0,
    sourceTraceId: typeof body.sourceTraceId === "string" ? body.sourceTraceId.slice(0, 120) : void 0
  };
}
var CorrectionMemory = class {
  constructor(store, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.store = store;
    this.workspaceId = workspaceId;
  }
  async list(status) {
    const records = await this.store.list(NAMESPACE2, this.workspaceId);
    return records.map((r) => r.payload).filter((c) => c && c.workspaceId === this.workspaceId && (!status || c.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async get(id) {
    const record = await this.store.get(NAMESPACE2, id, this.workspaceId);
    return record?.payload && record.payload.workspaceId === this.workspaceId ? record.payload : null;
  }
  async submit(input, actor, validation) {
    const existing = await this.list();
    const duplicate = existing.find(
      (c) => c.status !== "rejected" && c.question.trim().toLowerCase() === input.question.trim().toLowerCase() && c.correctedSql.trim() === input.correctedSql.trim()
    );
    if (duplicate) return duplicate;
    const example = {
      id: `cor_${crypto5.randomBytes(8).toString("hex")}`,
      workspaceId: this.workspaceId,
      question: input.question,
      correctedSql: input.correctedSql,
      schemaColumns: input.schemaColumns || [],
      datasetName: input.datasetName,
      notes: input.notes,
      status: "pending",
      createdBy: actor,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      sourceChatId: input.sourceChatId,
      sourceMessageId: input.sourceMessageId,
      sourceTraceId: input.sourceTraceId,
      validation
    };
    await this.store.set(NAMESPACE2, example.id, example, this.workspaceId);
    const all = await this.list();
    if (all.length > MAX_STORED) {
      const oldestReviewed = all.filter((c) => c.status === "rejected").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, all.length - MAX_STORED);
      for (const stale of oldestReviewed) {
        await this.store.delete(NAMESPACE2, stale.id, this.workspaceId);
      }
    }
    return example;
  }
  async review(id, decision, actor, note) {
    const example = await this.get(id);
    if (!example) throw new Error("Corre\xE7\xE3o n\xE3o encontrada.");
    if (example.status === decision) return example;
    example.status = decision;
    example.reviewedBy = actor;
    example.reviewedAt = (/* @__PURE__ */ new Date()).toISOString();
    example.reviewNote = note?.slice(0, MAX_NOTES);
    await this.store.set(NAMESPACE2, example.id, example, this.workspaceId);
    return example;
  }
  async findSimilar(question, limit = 3) {
    const approved = await this.list("approved");
    if (approved.length === 0) return [];
    const scores = questionSimilarities(question, approved.map((c) => c.question));
    return approved.map((c, i) => ({
      id: c.id,
      question: c.question,
      correctedSql: c.correctedSql,
      score: Math.round(scores[i] * 1e3) / 1e3,
      schemaColumns: c.schemaColumns
    })).filter((m) => m.score >= MIN_SIMILARITY).sort((a, b) => b.score - a.score).slice(0, limit);
  }
  async exportApproved() {
    const approved = await this.list("approved");
    return approved.map((c) => ({
      question: c.question,
      correctedSql: c.correctedSql,
      schemaColumns: c.schemaColumns,
      datasetName: c.datasetName,
      validated: Boolean(c.validation)
    }));
  }
};

// server/persistence/legacyMigration.ts
import fs11 from "node:fs/promises";
import path10 from "node:path";
var LEGACY_FILES = {
  "chats.json": "chats",
  "traces.json": "traces",
  "python_history.json": "python_history",
  "bi_dashboards.json": "bi_dashboards",
  "executive_reports.json": "reports",
  "db_connections.json": "connections",
  "sql_history.json": "sql_history"
};
async function migrateLegacySessionFiles(store, sessionsRoot) {
  let entries;
  try {
    entries = await fs11.readdir(sessionsRoot, { withFileTypes: true });
  } catch {
    return { sessions: 0, records: 0 };
  }
  let sessions = 0;
  let records = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    sessions += 1;
    const sessionId = entry.name;
    for (const [fileName, namespace] of Object.entries(LEGACY_FILES)) {
      const filePath = path10.join(sessionsRoot, sessionId, fileName);
      let raw;
      try {
        raw = await fs11.readFile(filePath, "utf-8");
      } catch {
        continue;
      }
      const existing = await store.get(namespace, sessionId);
      if (existing) continue;
      try {
        await store.set(namespace, sessionId, JSON.parse(raw));
        records += 1;
      } catch {
      }
    }
  }
  return { sessions, records };
}

// server/persistence/sessionFileSync.ts
import crypto6 from "node:crypto";
import fsp from "node:fs/promises";
import path11 from "node:path";
var CONTENT_TYPES = {
  ".csv": "text/csv",
  ".json": "application/json",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".pdf": "application/pdf"
};
var TEMP_FILE_MARKER = ".tmp-";
function contentTypeFor(filePath) {
  const ext = path11.extname(filePath).toLowerCase();
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}
function isNotFoundError(err) {
  return err?.code === "ENOENT";
}
async function writeFileAtomic(target, data) {
  const dir = path11.dirname(target);
  await fsp.mkdir(dir, { recursive: true });
  const tempPath = path11.join(
    dir,
    `.${path11.basename(target)}${TEMP_FILE_MARKER}${crypto6.randomBytes(6).toString("hex")}`
  );
  try {
    await fsp.writeFile(tempPath, data);
    await fsp.rename(tempPath, target);
  } catch (err) {
    await fsp.unlink(tempPath).catch(() => void 0);
    throw err;
  }
}
var SessionFileSync = class {
  constructor(objects, dataRoot) {
    this.objects = objects;
    this.hydrated = /* @__PURE__ */ new Set();
    this.manifest = /* @__PURE__ */ new Map();
    this.queues = /* @__PURE__ */ new Map();
    this.rootDir = path11.resolve(dataRoot);
  }
  runExclusive(sessionId, task) {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    const next = previous.catch(() => void 0).then(task);
    this.queues.set(sessionId, next);
    return next.finally(() => {
      if (this.queues.get(sessionId) === next) {
        this.queues.delete(sessionId);
      }
    });
  }
  sessionDir(sessionId) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(sessionId)) {
      throw new Error("Identificador de sess\xE3o inv\xE1lido.");
    }
    const dir = path11.resolve(this.rootDir, sessionId);
    if (!dir.startsWith(this.rootDir + path11.sep)) {
      throw new Error("Acesso negado ao diret\xF3rio da sess\xE3o.");
    }
    return dir;
  }
  signature(stat) {
    return `${stat.size}:${Math.round(stat.mtimeMs)}`;
  }
  async tryStatSignature(filePath) {
    try {
      return this.signature(await fsp.stat(filePath));
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }
  async walk(dir) {
    const files = [];
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }
    for (const entry of entries) {
      const full = path11.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...await this.walk(full));
      else if (!entry.name.includes(TEMP_FILE_MARKER)) files.push(full);
    }
    return files;
  }
  hydrateSession(sessionId) {
    return this.runExclusive(sessionId, async () => {
      if (this.hydrated.has(sessionId)) return;
      const dir = this.sessionDir(sessionId);
      const keys = await this.objects.list(sessionId);
      for (const key of keys) {
        const relative = key.slice(sessionId.length + 1);
        if (!relative) continue;
        const target = path11.join(dir, ...relative.split("/"));
        if (!target.startsWith(dir + path11.sep)) continue;
        const existingSig = await this.tryStatSignature(target);
        if (existingSig !== null) {
          this.manifest.set(key, existingSig);
          continue;
        }
        const data = await this.objects.get(key);
        if (!data) continue;
        await writeFileAtomic(target, data);
        const writtenSig = await this.tryStatSignature(target);
        if (writtenSig !== null) this.manifest.set(key, writtenSig);
      }
      this.hydrated.add(sessionId);
    });
  }
  syncSession(sessionId) {
    return this.runExclusive(sessionId, async () => {
      const dir = this.sessionDir(sessionId);
      const localFiles = await this.walk(dir);
      const remote = new Set(await this.objects.list(sessionId));
      const present = /* @__PURE__ */ new Set();
      for (const absolute of localFiles) {
        const relative = path11.relative(dir, absolute).split(path11.sep).join("/");
        const key = `${sessionId}/${relative}`;
        present.add(key);
        const signature = await this.tryStatSignature(absolute);
        if (signature === null) continue;
        if (this.manifest.get(key) === signature && remote.has(key)) continue;
        const data = await fsp.readFile(absolute);
        await this.objects.put(key, data, contentTypeFor(absolute));
        this.manifest.set(key, signature);
      }
      for (const key of remote) {
        if (!present.has(key)) {
          await this.objects.delete(key);
          this.manifest.delete(key);
        }
      }
    });
  }
};

// server/security/sandboxRunner.ts
import { execFileSync } from "node:child_process";
import fs12 from "node:fs";
import path12 from "node:path";
var BASE_RO_PATHS = ["/usr", "/usr/local", "/lib", "/lib64", "/bin", "/sbin"];
var SANDBOX_SCRIPT_DEST = "/sandbox/python_sandbox.py";
var SANDBOX_CSV_DEST = "/data/current.csv";
function detectBubblewrap() {
  try {
    const probe = execFileSync(
      "bwrap",
      [
        "--unshare-all",
        "--die-with-parent",
        "--ro-bind",
        "/",
        "/",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--tmpfs",
        "/tmp",
        "true"
      ],
      { timeout: 5e3, stdio: "ignore" }
    );
    void probe;
    return true;
  } catch {
    return false;
  }
}
function detectPythonRuntime() {
  try {
    const executable = execFileSync("python3", ["-c", "import sys; print(sys.executable)"], {
      encoding: "utf-8",
      timeout: 5e3
    }).trim();
    const prefix = execFileSync("python3", ["-c", "import sys; print(sys.prefix)"], {
      encoding: "utf-8",
      timeout: 5e3
    }).trim();
    return { executable: executable || "python3", prefix };
  } catch {
    return { executable: "python3", prefix: "" };
  }
}
function buildSandboxCommand(config) {
  const mounts = [];
  const addMount = (target) => {
    if (!target || !fs12.existsSync(target)) return;
    if (mounts.includes(target)) return;
    mounts.push(target);
  };
  for (const base of BASE_RO_PATHS) addMount(base);
  addMount(config.pythonPrefix);
  addMount(path12.dirname(config.pythonExecutable));
  for (const extra of config.extraReadOnlyPaths ?? []) addMount(extra);
  const args = ["--unshare-all", "--die-with-parent", "--new-session"];
  for (const mount of mounts) {
    args.push("--ro-bind", mount, mount);
  }
  args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--chdir", "/tmp");
  args.push("--dir", "/sandbox", "--dir", "/data");
  if (fs12.existsSync(path12.dirname(config.scriptPath))) {
    args.push("--ro-bind", path12.dirname(config.scriptPath), "/sandbox");
  }
  if (config.csvPath && fs12.existsSync(config.csvPath)) {
    args.push("--ro-bind", config.csvPath, SANDBOX_CSV_DEST);
  }
  args.push(config.pythonExecutable, SANDBOX_SCRIPT_DEST);
  return { command: "bwrap", args };
}

// server/httpCompression.ts
import fs13 from "node:fs";
import path13 from "node:path";
import zlib from "node:zlib";
function pickEncoding(header) {
  if (!header) return null;
  const accepted = /* @__PURE__ */ new Map();
  for (const part of header.split(",")) {
    const [rawToken, ...params] = part.trim().toLowerCase().split(";");
    const token = rawToken.trim();
    if (!token) continue;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.trim().split("=");
      if (key === "q") {
        const parsed = Number(value);
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    if (q > 0) accepted.set(token, q);
  }
  const br = accepted.get("br");
  const gzip = accepted.get("gzip");
  if (br === void 0 && gzip === void 0) return null;
  if (br !== void 0 && gzip !== void 0) return br >= gzip ? "br" : "gzip";
  return br !== void 0 ? "br" : "gzip";
}
function compressBuffer(buffer, encoding) {
  if (encoding === "br") {
    return zlib.brotliCompressSync(buffer, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
    });
  }
  return zlib.gzipSync(buffer, { level: 9 });
}
var COMPRESSIBLE_EXTS = /* @__PURE__ */ new Set([
  ".js",
  ".mjs",
  ".css",
  ".html",
  ".htm",
  ".svg",
  ".json",
  ".xml",
  ".txt"
]);
var STATIC_CONTENT_TYPES = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm"
};
function isCompressibleFile(filePath) {
  return COMPRESSIBLE_EXTS.has(path13.extname(filePath).toLowerCase());
}
function staticContentType(filePath) {
  return STATIC_CONTENT_TYPES[path13.extname(filePath).toLowerCase()] || "application/octet-stream";
}
function jsonCompressionMiddleware(req, res, next) {
  const encoding = pickEncoding(req.headers["accept-encoding"]);
  if (!encoding || req.method === "HEAD") {
    next();
    return;
  }
  const originalJson = res.json.bind(res);
  res.json = ((body) => {
    if (res.headersSent || body === void 0) {
      return originalJson(body);
    }
    let buffer;
    try {
      buffer = Buffer.from(JSON.stringify(body));
    } catch {
      return originalJson(body);
    }
    if (buffer.length < 1024) {
      return originalJson(body);
    }
    const compressed = compressBuffer(buffer, encoding);
    res.setHeader("Content-Encoding", encoding);
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", String(compressed.length));
    res.end(compressed);
    return res;
  });
  next();
}
function createPrecompressedStatic(distDir) {
  const cache = /* @__PURE__ */ new Map();
  const addFile = (relativePath) => {
    const absolutePath = path13.join(distDir, relativePath);
    if (!isCompressibleFile(relativePath)) return;
    try {
      const stat = fs13.statSync(absolutePath);
      if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return;
      const raw = fs13.readFileSync(absolutePath);
      cache.set(relativePath, {
        br: compressBuffer(raw, "br"),
        gzip: compressBuffer(raw, "gzip"),
        size: raw.length,
        mtimeMs: stat.mtimeMs
      });
    } catch {
    }
  };
  const walk = (dir, prefix = "") => {
    let entries;
    try {
      entries = fs13.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path13.join(dir, entry.name), rel);
      else if (entry.isFile()) addFile(rel);
    }
  };
  const warm = () => {
    cache.clear();
    walk(distDir);
  };
  const resolveRelative = (pathname) => {
    let relative;
    if (pathname === "/" || pathname === "/index.html") {
      relative = "index.html";
    } else if (!path13.extname(pathname)) {
      return null;
    } else {
      relative = pathname.replace(/^\/+/, "");
    }
    const resolved = path13.resolve(distDir, relative);
    if (resolved !== distDir && !resolved.startsWith(`${distDir}${path13.sep}`)) return null;
    return relative;
  };
  const serve = (req, res, relative, encoding) => {
    let entry = cache.get(relative);
    if (!entry) {
      addFile(relative);
      entry = cache.get(relative);
    }
    if (!entry) return false;
    const body = encoding === "br" ? entry.br : entry.gzip;
    const isHashedAsset = relative.startsWith("assets/");
    res.setHeader("Content-Encoding", encoding);
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Content-Type", staticContentType(relative));
    res.setHeader("Content-Length", String(body.length));
    res.setHeader("Cache-Control", isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache");
    res.status(200);
    if (req.method === "HEAD") {
      res.end();
      return true;
    }
    res.end(body);
    return true;
  };
  const middleware = (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    if (req.headers.range) {
      next();
      return;
    }
    const encoding = pickEncoding(req.headers["accept-encoding"]);
    if (!encoding) {
      next();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.originalUrl, "http://localhost").pathname);
    } catch {
      next();
      return;
    }
    const relative = resolveRelative(pathname);
    if (!relative) {
      next();
      return;
    }
    if (serve(req, res, relative, encoding)) return;
    next();
  };
  const sendIndex = (req, res) => {
    const encoding = pickEncoding(req.headers["accept-encoding"]);
    if (!encoding) return false;
    return serve(req, res, "index.html", encoding);
  };
  return { warm, middleware, sendIndex };
}
function staticCacheHeaders(distDir) {
  return (res, filePath) => {
    const relative = path13.relative(distDir, filePath).split(path13.sep).join("/");
    if (relative.startsWith("assets/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else if (relative.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-cache");
    } else {
      res.setHeader("Cache-Control", "public, max-age=3600");
    }
    if (isCompressibleFile(relative)) {
      res.setHeader("Vary", "Accept-Encoding");
    }
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path14.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var IS_PROD = process.env.NODE_ENV === "production";
var SESSION_COOKIE = "data_ai_sid";
var CSRF_COOKIE = "data_ai_csrf";
var envSessionSecret = process.env.SESSION_SECRET?.trim();
var envDbEncryptionKey = process.env.DB_ENCRYPTION_KEY?.trim();
if (IS_PROD && (!envSessionSecret || !envDbEncryptionKey)) {
  throw new Error(
    "Em produ\xE7\xE3o (NODE_ENV=production), defina SESSION_SECRET e DB_ENCRYPTION_KEY persistentes nas vari\xE1veis de ambiente."
  );
}
var SESSION_SECRET = envSessionSecret || crypto7.randomBytes(32).toString("hex");
var DB_VAULT_SECRET = envDbEncryptionKey || SESSION_SECRET;
var DB_VAULT_PREVIOUS_SECRET = process.env.DB_ENCRYPTION_KEY_PREVIOUS?.trim() || "";
if (!IS_PROD && (!envSessionSecret || !envDbEncryptionKey)) {
  console.warn(
    "[seguran\xE7a] SESSION_SECRET ou DB_ENCRYPTION_KEY ausente em desenvolvimento; usando chave ef\xEAmera em mem\xF3ria."
  );
}
var DATA_ROOT = path14.resolve(__dirname, "data", "sessions");
var persistence = createPersistenceFromEnv();
var sessionMetadataCache = configureSessionMetadataCache(persistence.metadata);
var metricStore = new MetricStore(persistence.metadata);
var correctionMemory = new CorrectionMemory(persistence.metadata);
var sessionFileSync = persistence.mode === "local" ? null : new SessionFileSync(persistence.objects, DATA_ROOT);
var PYTHON_SCRIPT = path14.resolve(__dirname, "python", "data_processor.py");
var ANALYTICS_TOOLS_SCRIPT = path14.resolve(__dirname, "python", "analytics_tools.py");
var SQL_ENGINE_SCRIPT = path14.resolve(__dirname, "python", "sql_engine.py");
var DB_ENGINE_SCRIPT = path14.resolve(__dirname, "python", "db_engine.py");
var PYTHON_SANDBOX_SCRIPT = path14.resolve(__dirname, "python", "python_sandbox.py");
var BI_ENGINE_SCRIPT = path14.resolve(__dirname, "python", "bi_engine.py");
var REPORT_EXPORTER_SCRIPT = path14.resolve(__dirname, "python", "report_exporter.py");
var pythonWorkers = new PythonWorkerPool("python3", getSanitizedPythonEnv());
pythonWorkers.register("processor", PYTHON_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register("db", DB_ENGINE_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register("bi", BI_ENGINE_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register("report", REPORT_EXPORTER_SCRIPT, { maxWorkers: 2 });
var resultCache = new SqliteResultCache(
  process.env.RESULT_CACHE_PATH?.trim() || path14.resolve(__dirname, "data", "result-cache.sqlite")
);
var BI_CACHE_TTL_MS = 5 * 60 * 1e3;
var BI_INSIGHTS_CACHE_TTL_MS = 30 * 60 * 1e3;
var BI_SCENARIO_CACHE_TTL_MS = 60 * 1e3;
var DB_SCHEMA_CACHE_TTL_MS = 10 * 60 * 1e3;
function fileSignature(filePath) {
  try {
    const st = fs14.statSync(filePath, { bigint: true });
    return `${st.mtimeNs}:${st.size}:${st.ino}`;
  } catch {
    return "missing";
  }
}
function hashCacheKey(prefix, value) {
  return `${prefix}:${crypto7.createHash("sha256").update(stableCacheStringify(value)).digest("hex")}`;
}
process.once("exit", () => {
  pythonWorkers.shutdown();
  resultCache.close();
});
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    pythonWorkers.shutdown();
    resultCache.close();
    process.exit(0);
  });
}
var ALLOWED_EXTS = /* @__PURE__ */ new Set([".csv", ".xlsx", ".xls"]);
var MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
var SAFE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
var CHAT_RATE_LIMIT_PER_MIN = 20;
var CHAT_MIN_INTERVAL_MS = 1e3;
var SANDBOX_ISOLATION = detectBubblewrap() ? "bubblewrap" : "ast-only";
var PYTHON_RUNTIME = detectPythonRuntime();
if (SANDBOX_ISOLATION === "ast-only") {
  console.warn(
    "[security] bubblewrap indispon\xEDvel: o sandbox Python usa apenas auditoria AST/runtime, sem namespaces de SO."
  );
}
var chatRateBuckets = /* @__PURE__ */ new Map();
var chatActiveRequests = /* @__PURE__ */ new Set();
fs14.mkdirSync(DATA_ROOT, { recursive: true });
function signSessionId(sid) {
  const sig = crypto7.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  return `${sid}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!SAFE_ID_RE.test(sid)) return null;
  const expected = crypto7.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto7.timingSafeEqual(a, b)) return null;
  return sid;
}
function csrfTokenFor(sessionId) {
  return crypto7.createHmac("sha256", SESSION_SECRET).update(`csrf:${sessionId}`).digest("base64url");
}
function timingSafeEqualStrings(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto7.timingSafeEqual(bufA, bufB);
}
function appendSetCookie(res, cookie) {
  const existing = res.getHeader("Set-Cookie");
  const list = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  res.setHeader("Set-Cookie", [...list, cookie]);
}
function setCsrfCookie(res, sid) {
  appendSetCookie(
    res,
    `${CSRF_COOKIE}=${csrfTokenFor(sid)}; Path=/;${IS_PROD ? " Secure;" : ""} SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
}
function setSessionCookie(res, sid) {
  appendSetCookie(
    res,
    `${SESSION_COOKIE}=${signSessionId(sid)}; Path=/; HttpOnly;${IS_PROD ? " Secure;" : ""} SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
  setCsrfCookie(res, sid);
}
function authSessionId(uid) {
  const digest = crypto7.createHash("sha256").update(`uid:${uid}`).digest("hex").slice(0, 32);
  return `uid_${digest}`;
}
async function getOrCreateSession(req, res, next) {
  const header = req.headers.authorization;
  const bearer = typeof header === "string" ? header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() : void 0;
  if (bearer && !isValidAdminApiToken(bearer)) {
    try {
      const user = await verifyFirebaseIdToken(bearer);
      if (!user) {
        res.status(401).json({
          ok: false,
          error: "Sess\xE3o de autentica\xE7\xE3o inv\xE1lida ou expirada. Fa\xE7a login novamente com sua conta Google."
        });
        return;
      }
      req.authUser = user;
      req.sessionId = authSessionId(user.uid);
      next();
      return;
    } catch {
      res.status(503).json({
        ok: false,
        error: "N\xE3o foi poss\xEDvel validar sua autentica\xE7\xE3o neste momento. Tente novamente em instantes."
      });
      return;
    }
  }
  const existing = verifySessionToken(req.cookies?.[SESSION_COOKIE]);
  if (existing) {
    req.sessionId = existing;
    if (req.cookies?.[CSRF_COOKIE] !== csrfTokenFor(existing)) {
      setCsrfCookie(res, existing);
    }
    next();
    return;
  }
  const newSid = `sess_${crypto7.randomBytes(16).toString("hex")}`;
  setSessionCookie(res, newSid);
  req.sessionId = newSid;
  next();
}
function requireCsrfCheck(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }
  if (req.authUser) {
    next();
    return;
  }
  const sid = req.sessionId;
  const expected = sid ? csrfTokenFor(sid) : "";
  const provided = req.headers["x-csrf-token"];
  if (expected && typeof provided === "string" && timingSafeEqualStrings(provided, expected)) {
    next();
    return;
  }
  res.status(403).json({
    ok: false,
    error: "Token CSRF ausente ou inv\xE1lido. Recarregue a p\xE1gina e tente novamente."
  });
}
function resolveSessionDir(sessionId) {
  if (!SAFE_ID_RE.test(sessionId)) {
    throw new Error("Sess\xE3o inv\xE1lida.");
  }
  const dir = path14.resolve(DATA_ROOT, sessionId);
  if (!dir.startsWith(DATA_ROOT + path14.sep)) {
    throw new Error("Acesso negado ao diret\xF3rio da sess\xE3o.");
  }
  fs14.mkdirSync(dir, { recursive: true });
  return dir;
}
function resolveDatasetDir(sessionId, datasetId) {
  if (!SAFE_ID_RE.test(datasetId)) {
    throw new Error("Identificador de base inv\xE1lido.");
  }
  const sessionDir = resolveSessionDir(sessionId);
  const dir = path14.resolve(sessionDir, datasetId);
  if (!dir.startsWith(sessionDir + path14.sep)) {
    throw new Error("Acesso negado \xE0 base de dados.");
  }
  return dir;
}
async function runPythonProcessor(action, payload) {
  const parsed = await pythonWorkers.call(
    "processor",
    { ...payload, action },
    6e4,
    "O processamento do arquivo excedeu o tempo limite."
  );
  if (!parsed.ok) {
    throw new Error(parsed.error || "Erro retornado pelo motor Pandas.");
  }
  return parsed;
}
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}
function safeBaseName(originalName) {
  const withoutExt = path14.basename(originalName, path14.extname(originalName));
  return withoutExt.replace(/[\r\n\0<>:"/\\|?*]+/g, " ").trim().slice(0, 120) || "Base importada";
}
var ALLOWED_MISSING_ACTIONS = /* @__PURE__ */ new Set([
  "keep",
  "drop_rows",
  "mean",
  "median",
  "mode",
  "zero",
  "empty",
  "constant"
]);
var ALLOWED_TYPES = /* @__PURE__ */ new Set(["string", "integer", "float", "datetime", "boolean"]);
function sanitizePlan(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const missingStrategies = {};
  if (input.missingStrategies && typeof input.missingStrategies === "object") {
    for (const [col, cfg] of Object.entries(input.missingStrategies)) {
      if (!cfg || typeof cfg !== "object") continue;
      const c = cfg;
      const action = typeof c.action === "string" && ALLOWED_MISSING_ACTIONS.has(c.action) ? c.action : "keep";
      if (action === "keep") continue;
      missingStrategies[col.slice(0, 128)] = {
        action,
        value: typeof c.value === "string" ? c.value.slice(0, 120) : void 0
      };
    }
  }
  const typeCasts = {};
  if (input.typeCasts && typeof input.typeCasts === "object") {
    for (const [col, target] of Object.entries(input.typeCasts)) {
      if (typeof target === "string" && ALLOWED_TYPES.has(target)) {
        typeCasts[col.slice(0, 128)] = target;
      }
    }
  }
  const duplicateSubset = Array.isArray(input.duplicateSubset) ? input.duplicateSubset.filter((x) => typeof x === "string").slice(0, 50) : void 0;
  return {
    removeDuplicates: Boolean(input.removeDuplicates),
    duplicateKeep: input.duplicateKeep === "last" ? "last" : "first",
    duplicateSubset,
    trimStrings: Boolean(input.trimStrings),
    missingStrategies,
    typeCasts
  };
}
function readDatasetMeta(datasetDir) {
  const metaPath = path14.join(datasetDir, "metadata.json");
  if (!fs14.existsSync(metaPath)) return null;
  try {
    return JSON.parse(fs14.readFileSync(metaPath, "utf-8"));
  } catch {
    return null;
  }
}
function writeDatasetMeta(datasetDir, meta) {
  fs14.writeFileSync(path14.join(datasetDir, "metadata.json"), JSON.stringify(meta, null, 2), "utf-8");
}
var app = express();
app.set("trust proxy", 1);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (IS_PROD) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: "5mb" }));
app.use(jsonCompressionMiddleware);
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path14.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error("Formato inv\xE1lido. Envie apenas arquivos CSV, XLSX ou XLS."));
      return;
    }
    cb(null, true);
  }
});
var SERVER_BOOT_TS = Date.now();
var globalApiLimiter = createSlidingRateLimiter({
  windowMs: 6e4,
  maxRequests: 180,
  message: "Limite global de requisi\xE7\xF5es atingido. Aguarde alguns segundos e tente novamente."
});
var aiRouteLimiter = createSlidingRateLimiter({
  windowMs: 6e4,
  maxRequests: 35,
  message: "Muitas chamadas aos modelos de IA em pouco tempo. Aguarde alguns segundos."
});
var uploadRouteLimiter = createSlidingRateLimiter({
  windowMs: 6e4,
  maxRequests: 25,
  message: "Muitos uploads em sequ\xEAncia. Aguarde alguns segundos antes de enviar outro arquivo."
});
var api = express.Router();
api.use(getOrCreateSession);
api.use((req, res, next) => {
  const sessionId = req.sessionId;
  Promise.all([
    sessionMetadataCache.hydrate(sessionId),
    sessionFileSync ? sessionFileSync.hydrateSession(sessionId) : Promise.resolve()
  ]).then(() => {
    res.on("finish", () => {
      void sessionMetadataCache.flush(sessionId).catch((err) => {
        console.error("[persistence] Falha ao gravar metadados da sess\xE3o:", err);
      });
      if (sessionFileSync && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
        void sessionFileSync.syncSession(sessionId).catch((err) => {
          console.error("[persistence] Falha ao sincronizar arquivos da sess\xE3o:", err);
        });
      }
    });
    next();
  }).catch(next);
});
api.use(requireCsrfCheck);
api.use(globalApiLimiter);
api.get("/health", (_req, res) => {
  res.json({
    ok: true,
    engine: "python3-pandas",
    formats: ["csv", "xlsx", "xls"],
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_TS) / 1e3),
    rateLimitActive: true,
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      deepseek: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      openai: Boolean(process.env.OPENAI_API_KEY?.trim())
    },
    sandboxIsolation: SANDBOX_ISOLATION,
    persistence: persistence.mode
  });
});
api.get("/session", (req, res) => {
  res.json({ ok: true, csrfToken: csrfTokenFor(req.sessionId) });
});
api.use("/ai", aiRouteLimiter, createAiRouter(getAIService()));
api.use("/datasets/upload", uploadRouteLimiter);
api.get("/datasets", (req, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId);
    const entries = fs14.readdirSync(sessionDir, { withFileTypes: true });
    const list = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const meta = readDatasetMeta(path14.join(sessionDir, entry.name));
      if (meta && meta.sessionId === req.sessionId) {
        list.push(meta);
      }
    }
    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ ok: true, datasets: list });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao listar bases." });
  }
});
api.post("/datasets/upload", (req, res) => {
  upload.single("file")(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = uploadErr instanceof multer.MulterError && uploadErr.code === "LIMIT_FILE_SIZE" ? "O arquivo excede o limite m\xE1ximo de 25 MB." : uploadErr.message || "Falha no upload do arquivo.";
      res.status(400).json({ ok: false, error: msg });
      return;
    }
    if (!req.file) {
      res.status(400).json({ ok: false, error: "Nenhum arquivo foi enviado." });
      return;
    }
    const originalName = req.file.originalname;
    const ext = path14.extname(originalName).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      res.status(400).json({ ok: false, error: "Formato inv\xE1lido. Utilize CSV, XLSX ou XLS." });
      return;
    }
    if (ext === ".xlsx") {
      const sig = req.file.buffer.subarray(0, 4);
      if (!(sig[0] === 80 && sig[1] === 75)) {
        res.status(400).json({ ok: false, error: "Arquivo XLSX corrompido ou formato incompat\xEDvel." });
        return;
      }
    } else if (ext === ".xls") {
      const sig = req.file.buffer.subarray(0, 4);
      if (!(sig[0] === 208 && sig[1] === 207 && sig[2] === 17 && sig[3] === 224)) {
        res.status(400).json({ ok: false, error: "Arquivo XLS inv\xE1lido ou corrompido." });
        return;
      }
    }
    const datasetId = `ds_${crypto7.randomBytes(10).toString("hex")}`;
    let datasetDir = "";
    try {
      datasetDir = resolveDatasetDir(req.sessionId, datasetId);
      fs14.mkdirSync(datasetDir, { recursive: true });
      const rawPath = path14.join(datasetDir, `upload${ext}`);
      const originalCsv = path14.join(datasetDir, "original.csv");
      const currentCsv = path14.join(datasetDir, "current.csv");
      fs14.writeFileSync(rawPath, req.file.buffer);
      const sheetName = typeof req.body?.sheetName === "string" && req.body.sheetName.trim() ? req.body.sheetName.trim().slice(0, 120) : void 0;
      const pyResult = await runPythonProcessor("ingest", {
        rawPath,
        ext,
        originalCsv,
        currentCsv,
        sheetName
      });
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const profile = pyResult.profile;
      const customName = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 120) : safeBaseName(originalName);
      const customDesc = typeof req.body?.description === "string" && req.body.description.trim() ? req.body.description.trim().slice(0, 400) : `Base importada de ${originalName} e processada via Python/Pandas.`;
      const meta = {
        id: datasetId,
        sessionId: req.sessionId,
        name: customName,
        originalFileName: path14.basename(originalName).slice(0, 180),
        description: customDesc,
        sourceType: ext.slice(1),
        sizeBytes: req.file.size,
        sizeLabel: formatBytes(req.file.size),
        uploadedAt: now,
        updatedAt: now,
        treatmentHistory: [],
        profile
      };
      writeDatasetMeta(datasetDir, meta);
      res.status(201).json({ ok: true, dataset: meta });
    } catch (err) {
      if (datasetDir && fs14.existsSync(datasetDir)) {
        fs14.rmSync(datasetDir, { recursive: true, force: true });
      }
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Erro ao interpretar arquivo com Pandas."
      });
    }
  });
});
api.get("/datasets/:id", (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base de dados n\xE3o encontrada nesta sess\xE3o." });
      return;
    }
    res.json({ ok: true, dataset: meta });
  } catch {
    res.status(400).json({ ok: false, error: "Identificador de base inv\xE1lido." });
  }
});
api.get("/datasets/:id/gemini-context", (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    res.json({
      ok: true,
      context: {
        datasetId: meta.id,
        name: meta.name,
        sourceType: meta.sourceType,
        sizeLabel: meta.sizeLabel,
        updatedAt: meta.updatedAt,
        geminiContext: meta.profile.geminiContext
      }
    });
  } catch {
    res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
  }
});
api.post("/datasets/:id/sheet", async (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    const sheetName = typeof req.body?.sheetName === "string" ? req.body.sheetName.trim() : "";
    if (!sheetName) {
      res.status(400).json({ ok: false, error: "Informe o nome da planilha." });
      return;
    }
    const rawPath = path14.join(dir, `upload.${meta.sourceType}`);
    const pyResult = await runPythonProcessor("ingest", {
      rawPath,
      ext: `.${meta.sourceType}`,
      originalCsv: path14.join(dir, "original.csv"),
      currentCsv: path14.join(dir, "current.csv"),
      sheetName
    });
    meta.profile = pyResult.profile;
    meta.treatmentHistory = [];
    meta.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    writeDatasetMeta(dir, meta);
    res.json({ ok: true, dataset: meta });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao alternar planilha."
    });
  }
});
api.post("/datasets/:id/transform/preview", async (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    const plan = sanitizePlan(req.body?.plan);
    const pyResult = await runPythonProcessor("preview_transform", {
      currentCsv: path14.join(dir, "current.csv"),
      plan
    });
    res.json(pyResult);
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao simular tratamento."
    });
  }
});
api.post("/datasets/:id/transform/apply", async (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    const plan = sanitizePlan(req.body?.plan);
    const pyResult = await runPythonProcessor("apply_transform", {
      currentCsv: path14.join(dir, "current.csv"),
      plan
    });
    const before = pyResult.before;
    const after = pyResult.after;
    const changes = pyResult.changes || [];
    const warnings = pyResult.warnings || [];
    meta.profile = pyResult.profile;
    meta.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    meta.treatmentHistory = [
      {
        id: `tr_${crypto7.randomBytes(6).toString("hex")}`,
        appliedAt: meta.updatedAt,
        changes,
        warnings,
        beforeRows: before.rowCount,
        afterRows: after.rowCount
      },
      ...meta.treatmentHistory.slice(0, 19)
    ];
    writeDatasetMeta(dir, meta);
    res.json({
      ok: true,
      dataset: meta,
      before: pyResult.before,
      after: pyResult.after,
      changes,
      warnings
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao aplicar tratamento."
    });
  }
});
api.post("/datasets/:id/reset", async (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    const pyResult = await runPythonProcessor("reset_original", {
      originalCsv: path14.join(dir, "original.csv"),
      currentCsv: path14.join(dir, "current.csv")
    });
    meta.profile = pyResult.profile;
    meta.treatmentHistory = [];
    meta.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    writeDatasetMeta(dir, meta);
    res.json({ ok: true, dataset: meta });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao restaurar base original."
    });
  }
});
api.get("/datasets/:id/export", (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    const currentCsv = path14.join(dir, "current.csv");
    if (!fs14.existsSync(currentCsv)) {
      res.status(404).json({ ok: false, error: "Arquivo processado n\xE3o encontrado." });
      return;
    }
    const safeDownload = `${safeBaseName(meta.name).replace(/\s+/g, "_").toLowerCase()}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeDownload}"`);
    res.sendFile(currentCsv);
  } catch {
    res.status(400).json({ ok: false, error: "Falha ao exportar arquivo." });
  }
});
api.delete("/datasets/:id", (req, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: "Base n\xE3o encontrada." });
      return;
    }
    fs14.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  } catch {
    res.status(400).json({ ok: false, error: "Falha ao remover base." });
  }
});
function readSessionChats(sessionId) {
  return sessionMetadataCache.get(sessionId, "chats", []);
}
function writeSessionChats(sessionId, sessions) {
  sessionMetadataCache.set(sessionId, "chats", sessions.slice(0, 30));
}
function checkChatRateLimit(sessionId) {
  if (chatActiveRequests.has(sessionId)) {
    return {
      ok: false,
      error: "Aguarde a resposta da pergunta atual antes de enviar uma nova mensagem.",
      retryAfter: 2
    };
  }
  const now = Date.now();
  const windowStart = now - 6e4;
  const timestamps = (chatRateBuckets.get(sessionId) || []).filter((ts) => ts > windowStart);
  if (timestamps.length > 0 && now - timestamps[timestamps.length - 1] < CHAT_MIN_INTERVAL_MS) {
    return {
      ok: false,
      error: "Muitas mensagens seguidas. Aguarde um segundo antes de enviar novamente.",
      retryAfter: 2
    };
  }
  if (timestamps.length >= CHAT_RATE_LIMIT_PER_MIN) {
    const retryAfter = Math.max(1, Math.ceil((timestamps[0] + 6e4 - now) / 1e3));
    return {
      ok: false,
      error: `Limite de ${CHAT_RATE_LIMIT_PER_MIN} perguntas por minuto atingido. Tente novamente em ${retryAfter}s.`,
      retryAfter
    };
  }
  timestamps.push(now);
  chatRateBuckets.set(sessionId, timestamps);
  return { ok: true };
}
api.get("/chat/status", (req, res) => {
  const now = Date.now();
  const recent = (chatRateBuckets.get(req.sessionId) || []).filter((ts) => ts > now - 6e4);
  res.json({
    ok: true,
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: GEMINI_MODEL,
    rateLimitPerMinute: CHAT_RATE_LIMIT_PER_MIN,
    remainingInWindow: Math.max(0, CHAT_RATE_LIMIT_PER_MIN - recent.length)
  });
});
api.get("/chat/sessions", (req, res) => {
  try {
    const sessions = readSessionChats(req.sessionId);
    sessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ ok: true, sessions });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao carregar conversas." });
  }
});
api.post("/chat/sessions", (req, res) => {
  try {
    const sessions = readSessionChats(req.sessionId);
    const datasetId = typeof req.body?.datasetId === "string" && SAFE_ID_RE.test(req.body.datasetId) ? req.body.datasetId : void 0;
    const newSession = {
      id: `chat_${crypto7.randomBytes(8).toString("hex")}`,
      title: "Nova conversa",
      datasetId,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      messages: []
    };
    const next = [newSession, ...sessions];
    writeSessionChats(req.sessionId, next);
    res.status(201).json({ ok: true, session: newSession });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao criar conversa." });
  }
});
api.delete("/chat/sessions/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador de conversa inv\xE1lido." });
      return;
    }
    const sessions = readSessionChats(req.sessionId);
    const next = sessions.filter((s) => s.id !== req.params.id);
    writeSessionChats(req.sessionId, next);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao remover conversa." });
  }
});
api.post("/chat", async (req, res) => {
  const sessionId = req.sessionId;
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const requestedChatId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
  const requestedDatasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  if (!message) {
    res.status(400).json({ ok: false, error: "Digite uma pergunta antes de enviar." });
    return;
  }
  if (message.length > 4e3) {
    res.status(400).json({ ok: false, error: "A pergunta excede o limite de 4.000 caracteres." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter
    });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    let datasetMeta = null;
    let currentCsvPath = null;
    if (requestedDatasetId) {
      if (!SAFE_ID_RE.test(requestedDatasetId)) {
        res.status(400).json({ ok: false, error: "Identificador de base inv\xE1lido." });
        return;
      }
      const dir = resolveDatasetDir(sessionId, requestedDatasetId);
      const meta = readDatasetMeta(dir);
      if (meta && meta.sessionId === sessionId) {
        datasetMeta = {
          id: meta.id,
          name: meta.name,
          originalFileName: meta.originalFileName,
          sizeLabel: meta.sizeLabel,
          geminiContext: meta.profile.geminiContext || {}
        };
        currentCsvPath = path14.join(dir, "current.csv");
      }
    }
    const sessions = readSessionChats(sessionId);
    let session = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : void 0;
    if (!session) {
      session = {
        id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto7.randomBytes(8).toString("hex")}`,
        title: message.length > 46 ? `${message.slice(0, 46)}...` : message,
        datasetId: datasetMeta?.id,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        messages: []
      };
      sessions.unshift(session);
    }
    const historyForGemini = session.messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content
    }));
    const agentResult = await runDataAgent({
      question: message,
      history: historyForGemini,
      datasetMeta,
      currentCsvPath,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT
    });
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const userMessage = {
      id: `msg_${crypto7.randomBytes(6).toString("hex")}`,
      role: "user",
      content: message,
      timestamp: now,
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name
    };
    const assistantMessage = {
      id: `msg_${crypto7.randomBytes(6).toString("hex")}`,
      role: "assistant",
      content: agentResult.reply,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name,
      attachments: agentResult.attachments,
      toolTrace: agentResult.toolTrace,
      model: agentResult.model,
      durationMs: agentResult.durationMs
    };
    if (session.messages.length === 0) {
      session.title = message.length > 46 ? `${message.slice(0, 46)}...` : message;
    }
    session.datasetId = datasetMeta?.id ?? session.datasetId;
    session.updatedAt = assistantMessage.timestamp;
    session.messages = [...session.messages, userMessage, assistantMessage].slice(-60);
    const updatedSessions = [session, ...sessions.filter((s) => s.id !== session.id)];
    writeSessionChats(sessionId, updatedSessions);
    res.json({
      ok: true,
      session,
      userMessage,
      assistantMessage
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
function readSessionTraces(sessionId) {
  return sessionMetadataCache.get(sessionId, "traces", []);
}
function writeSessionTraces(sessionId, traces) {
  sessionMetadataCache.set(sessionId, "traces", traces.slice(0, 40));
}
function traceToAttachments(trace) {
  const attachments = [];
  if (trace.metrics && trace.metrics.length > 0) {
    attachments.push({
      type: "metrics",
      metrics: trace.metrics.map((m) => ({ label: m.label, value: m.value }))
    });
  }
  if (trace.chart && trace.chart.data.length > 0) {
    attachments.push({
      type: "chart",
      title: trace.chart.title,
      chartType: trace.chart.chartType,
      seriesLabels: { primary: trace.chart.primaryLabel },
      chartData: trace.chart.data
    });
  }
  if (trace.table && trace.table.rows.length > 0) {
    attachments.push({
      type: "table",
      title: trace.table.title,
      columns: trace.table.columns,
      rows: trace.table.rows
    });
  }
  if (trace.sqlResult && trace.sqlResult.sql) {
    attachments.push({
      type: "code",
      title: trace.sqlResult.error ? "Consulta SQL (com erro)" : "Consulta SQL executada",
      language: "sql",
      code: trace.sqlResult.sql
    });
  }
  return attachments;
}
function loadSessionDatasetForAgent(sessionId, requestedDatasetId) {
  if (!requestedDatasetId) {
    return { datasetMeta: null, currentCsvPath: null };
  }
  if (!SAFE_ID_RE.test(requestedDatasetId)) {
    throw new Error("Identificador de base inv\xE1lido.");
  }
  const dir = resolveDatasetDir(sessionId, requestedDatasetId);
  const meta = readDatasetMeta(dir);
  if (!meta || meta.sessionId !== sessionId) {
    return { datasetMeta: null, currentCsvPath: null };
  }
  return {
    datasetMeta: {
      id: meta.id,
      name: meta.name,
      originalFileName: meta.originalFileName,
      sizeLabel: meta.sizeLabel,
      geminiContext: meta.profile.geminiContext || {}
    },
    currentCsvPath: path14.join(dir, "current.csv")
  };
}
api.get("/agents/status", (_req, res) => {
  const aiProviders = getAIService().listProviders();
  res.json({
    ok: true,
    configured: aiProviders.some((provider) => provider.configured && provider.enabled),
    model: ORCHESTRATOR_MODEL,
    providers: aiProviders.map((provider) => ({
      id: provider.id,
      label: provider.label,
      model: provider.model,
      enabled: provider.enabled,
      configured: provider.configured
    })),
    agents: [
      "Agente Orquestrador",
      "Agente SQL",
      "Agente Python",
      "Agente Visualiza\xE7\xE3o",
      "Agente Analista"
    ]
  });
});
api.get("/agents/traces", (req, res) => {
  try {
    const traces = readSessionTraces(req.sessionId);
    traces.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ ok: true, traces });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao listar execu\xE7\xF5es." });
  }
});
api.get("/agents/traces/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador de execu\xE7\xE3o inv\xE1lido." });
      return;
    }
    const traces = readSessionTraces(req.sessionId);
    const found = traces.find((t) => t.id === req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: "Execu\xE7\xE3o de an\xE1lise n\xE3o encontrada." });
      return;
    }
    res.json({ ok: true, trace: found });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao consultar execu\xE7\xE3o." });
  }
});
api.delete("/agents/traces/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador de execu\xE7\xE3o inv\xE1lido." });
      return;
    }
    const traces = readSessionTraces(req.sessionId);
    writeSessionTraces(
      req.sessionId,
      traces.filter((t) => t.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao excluir execu\xE7\xE3o." });
  }
});
api.post("/agents/run", async (req, res) => {
  const sessionId = req.sessionId;
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const requestedDatasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  const requestedChatId = typeof req.body?.chatSessionId === "string" ? req.body.chatSessionId.trim() : "";
  const extraGuidance = typeof req.body?.extraGuidance === "string" ? req.body.extraGuidance.trim().slice(0, 600) : void 0;
  const rawProvider = typeof req.body?.provider === "string" ? req.body.provider.trim().toLowerCase() : "";
  let selectedProvider;
  if (rawProvider && rawProvider !== "auto") {
    if (!isAIProviderId(rawProvider)) {
      res.status(400).json({ ok: false, error: "Provedor de IA inv\xE1lido. Escolha Gemini, Claude, DeepSeek, ChatGPT ou Autom\xE1tico." });
      return;
    }
    selectedProvider = rawProvider;
  }
  const syncChat = req.body?.syncChat !== false && Boolean(requestedChatId || req.body?.syncChat === true);
  if (!question) {
    res.status(400).json({ ok: false, error: "Digite uma pergunta para iniciar a an\xE1lise multiagente." });
    return;
  }
  if (question.length > 4e3) {
    res.status(400).json({ ok: false, error: "A pergunta excede o limite de 4.000 caracteres." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter
    });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta, currentCsvPath } = loadSessionDatasetForAgent(sessionId, requestedDatasetId);
    const sessions = readSessionChats(sessionId);
    let chatSession = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : void 0;
    const historyForAgent = chatSession ? chatSession.messages.slice(-8).map((m) => ({ role: m.role, content: m.content })) : [];
    const officialMetrics = await metricStore.matches(question);
    const sqlExamples = await correctionMemory.findSimilar(question);
    const trace = await executeMultiAgentAnalysis({
      question,
      history: historyForAgent,
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance,
      provider: selectedProvider,
      officialMetrics,
      sqlExamples
    });
    const traces = readSessionTraces(sessionId);
    writeSessionTraces(sessionId, [trace, ...traces.filter((t) => t.id !== trace.id)]);
    if (syncChat) {
      if (!chatSession) {
        chatSession = {
          id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto7.randomBytes(8).toString("hex")}`,
          title: question.length > 46 ? `${question.slice(0, 46)}...` : question,
          datasetId: datasetMeta?.id,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          messages: []
        };
      }
      const agentsUsed = Array.from(
        new Set(
          trace.steps.filter((s) => s.status !== "skipped").map((s) => s.agentName)
        )
      );
      const toolTrace = trace.steps.filter((s) => s.status !== "skipped").map((s) => ({
        tool: s.toolsUsed[0] || s.agent,
        arguments: s.inputPreview || {},
        ok: s.status !== "failed",
        summary: `${s.agentName}: ${s.summary}`
      }));
      const userMessage = {
        id: `msg_${crypto7.randomBytes(6).toString("hex")}`,
        role: "user",
        content: question,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name
      };
      const assistantMessage = {
        id: `msg_${crypto7.randomBytes(6).toString("hex")}`,
        role: "assistant",
        content: trace.finalAnswer,
        timestamp: trace.createdAt,
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name,
        attachments: traceToAttachments(trace),
        toolTrace,
        traceId: trace.id,
        agentsUsed,
        provider: trace.provider,
        model: trace.model,
        durationMs: trace.totalDurationMs,
        confidenceSeal: trace.confidenceSeal
      };
      if (chatSession.messages.length === 0) {
        chatSession.title = question.length > 46 ? `${question.slice(0, 46)}...` : question;
      }
      chatSession.datasetId = datasetMeta?.id ?? chatSession.datasetId;
      chatSession.updatedAt = assistantMessage.timestamp;
      chatSession.messages = [...chatSession.messages, userMessage, assistantMessage].slice(-60);
      writeSessionChats(sessionId, [chatSession, ...sessions.filter((s) => s.id !== chatSession.id)]);
      res.json({ ok: true, trace, session: chatSession, userMessage, assistantMessage });
      return;
    }
    res.json({ ok: true, trace });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
api.post("/agents/traces/:id/retry", async (req, res) => {
  const sessionId = req.sessionId;
  if (!SAFE_ID_RE.test(req.params.id)) {
    res.status(400).json({ ok: false, error: "Identificador de execu\xE7\xE3o inv\xE1lido." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter
    });
    return;
  }
  const existingTraces = readSessionTraces(sessionId);
  const original = existingTraces.find((t) => t.id === req.params.id);
  if (!original) {
    res.status(404).json({ ok: false, error: "Execu\xE7\xE3o original n\xE3o encontrada." });
    return;
  }
  const extraGuidance = typeof req.body?.extraGuidance === "string" && req.body.extraGuidance.trim() ? req.body.extraGuidance.trim().slice(0, 600) : `Nova execu\xE7\xE3o solicitada pelo usu\xE1rio ap\xF3s revis\xE3o da an\xE1lise anterior (${original.id}). Revise poss\xEDveis inconsist\xEAncias e valide os c\xE1lculos.`;
  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta, currentCsvPath } = loadSessionDatasetForAgent(
      sessionId,
      original.datasetId || ""
    );
    const officialMetrics = await metricStore.matches(original.question);
    const sqlExamples = await correctionMemory.findSimilar(original.question);
    const trace = await executeMultiAgentAnalysis({
      question: original.question,
      history: [],
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance,
      officialMetrics,
      sqlExamples
    });
    writeSessionTraces(sessionId, [trace, ...existingTraces.filter((t) => t.id !== trace.id)]);
    res.json({ ok: true, trace });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
async function runDbEngine(payload, timeoutMs = 25e3) {
  const action = String(payload.action || "");
  const datasetCsvMap = payload.datasetCsvMap;
  let cacheKey = null;
  if (action === "inspect_schema" && payload.sourceMode === "dataset" && datasetCsvMap && typeof datasetCsvMap === "object") {
    const map = datasetCsvMap;
    cacheKey = hashCacheKey("db:schema", {
      dataset: Object.keys(map).sort().map((table) => [table, map[table], fileSignature(map[table])]),
      allowedTables: payload.allowedTables ?? null,
      filterToAllowed: Boolean(payload.filterToAllowed)
    });
    const cached = resultCache.get(cacheKey);
    if (cached) return cached;
  }
  let parsed;
  try {
    parsed = await pythonWorkers.call(
      "db",
      payload,
      timeoutMs,
      "A opera\xE7\xE3o SQLAlchemy excedeu o tempo limite de execu\xE7\xE3o. Tente novamente ou reduza o volume de dados."
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Falha ao executar opera\xE7\xE3o SQLAlchemy.";
    throw new Error(formatFriendlySqlError(message));
  }
  if (!parsed.ok) {
    const error = new Error(
      formatFriendlySqlError(parsed.error || "Erro retornado pelo motor SQLAlchemy.")
    );
    if (parsed.validation) error.validation = parsed.validation;
    throw error;
  }
  if (cacheKey) resultCache.set(cacheKey, parsed, DB_SCHEMA_CACHE_TTL_MS);
  return parsed;
}
function sanitizeDbPermissions(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const role = obj.role === "viewer" || obj.role === "admin" ? obj.role : "analyst";
  const maxAllowedByRole = role === "viewer" ? 100 : 500;
  const maxRowsRaw = Number(obj.maxRows || (role === "viewer" ? 100 : 200));
  const timeoutRaw = Number(obj.timeoutSec || 8);
  return {
    role,
    allowOnlySelect: obj.allowOnlySelect === false ? false : true,
    // SELECT por padrão!
    maxRows: Math.max(1, Math.min(Number.isFinite(maxRowsRaw) ? Math.floor(maxRowsRaw) : 200, maxAllowedByRole)),
    timeoutSec: Math.max(2, Math.min(Number.isFinite(timeoutRaw) ? Math.floor(timeoutRaw) : 8, 15)),
    allowAiAccess: obj.allowAiAccess === false ? false : true
  };
}
function requestsPrivilegedDbPermissions(raw) {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw;
  return obj.allowOnlySelect === false || obj.role === "admin";
}
function requireAdminForPrivilegedDbPermissions(req, res, next) {
  if (requestsPrivilegedDbPermissions(req.body?.permissions)) {
    void requireAuthenticatedAdmin(req, res, next);
    return;
  }
  next();
}
function safeTableIdentifier(name) {
  const cleaned = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
  if (!cleaned) return "dados";
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}
function buildSessionDatasetCsvMap(sessionId, singleDatasetId) {
  const sessionDir = resolveSessionDir(sessionId);
  const entries = fs14.readdirSync(sessionDir, { withFileTypes: true });
  const csvMap = {};
  const labelMap = {};
  const usedNames = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    if (singleDatasetId && entry.name !== singleDatasetId) continue;
    const dir = path14.join(sessionDir, entry.name);
    const csvPath = path14.join(dir, "current.csv");
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== sessionId || !fs14.existsSync(csvPath)) continue;
    let tblName = safeTableIdentifier(meta.name);
    let suffix = 2;
    while (usedNames.has(tblName)) {
      tblName = `${safeTableIdentifier(meta.name)}_${suffix++}`;
    }
    usedNames.add(tblName);
    csvMap[tblName] = csvPath;
    labelMap[tblName] = meta.name;
  }
  return { csvMap, labelMap };
}
function decryptVaultCredentials(blob) {
  try {
    return decryptCredentials(blob, DB_VAULT_SECRET);
  } catch (err) {
    if (DB_VAULT_PREVIOUS_SECRET) {
      return decryptCredentials(blob, DB_VAULT_PREVIOUS_SECRET);
    }
    throw err;
  }
}
function buildConnectionPayload(conn) {
  const creds = decryptVaultCredentials(conn.encryptedCredentials);
  return {
    host: conn.host,
    port: conn.port,
    database: conn.database,
    schema: conn.schema,
    sslMode: conn.sslMode,
    username: creds.username,
    password: creds.password
  };
}
api.get("/db/connections", (req, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId);
    const list = readConnectionsFile(sessionDir);
    res.json({ ok: true, connections: list.map(toPublicConnection) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao listar conex\xF5es." });
  }
});
api.post("/db/connections", requireAdminForPrivilegedDbPermissions, async (req, res) => {
  try {
    const sessionId = req.sessionId;
    const sessionDir = resolveSessionDir(sessionId);
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 120) : "";
    const uri = typeof req.body?.uri === "string" ? req.body.uri.trim() : "";
    const schema = typeof req.body?.schema === "string" && req.body.schema.trim() ? req.body.schema.trim().replace(/[^a-zA-Z0-9_]/g, "").slice(0, 64) || "public" : "public";
    const testOnSave = req.body?.testOnSave !== false;
    let engine = req.body?.engine === "supabase" ? "supabase" : "postgresql";
    let host = "";
    let port = 5432;
    let database = "";
    let username = "";
    let password = "";
    let sslMode = "require";
    if (uri) {
      const parsed = parseConnectionUri(uri);
      host = parsed.host;
      port = parsed.port;
      database = parsed.database;
      username = parsed.username;
      password = parsed.password;
      sslMode = parsed.sslMode;
      engine = req.body?.engine === "supabase" || req.body?.engine === "postgresql" ? req.body.engine : parsed.engine;
    } else {
      host = typeof req.body?.host === "string" ? req.body.host.trim().slice(0, 255) : "";
      port = Number(req.body?.port || 5432);
      database = typeof req.body?.database === "string" ? req.body.database.trim().slice(0, 128) : "";
      username = typeof req.body?.username === "string" ? req.body.username.trim().slice(0, 128) : "";
      password = typeof req.body?.password === "string" ? req.body.password : "";
      const rawSsl = String(req.body?.sslMode || "require").toLowerCase();
      sslMode = ["require", "verify-ca", "verify-full", "prefer", "disable"].includes(rawSsl) ? rawSsl : "require";
    }
    if (!name || !host || !database || !username) {
      res.status(400).json({ ok: false, error: "Preencha nome, host, banco de dados e usu\xE1rio (ou informe uma URI v\xE1lida)." });
      return;
    }
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      res.status(400).json({ ok: false, error: "Porta inv\xE1lida. Informe um valor entre 1 e 65535." });
      return;
    }
    const existingConnections = readConnectionsFile(sessionDir);
    const existingByName = existingConnections.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (existingByName) {
      res.json({ ok: true, connection: toPublicConnection(existingByName) });
      return;
    }
    const permissions = sanitizeDbPermissions(req.body?.permissions);
    const allowedTables = Array.isArray(req.body?.allowedTables) ? req.body.allowedTables.filter((t) => typeof t === "string" && t.trim().length > 0).slice(0, 200) : [];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `dbc_${crypto7.randomBytes(8).toString("hex")}`,
      sessionId,
      name,
      engine,
      host,
      port,
      database,
      schema,
      sslMode,
      encryptedCredentials: encryptCredentials({ username, password }, DB_VAULT_SECRET),
      status: "pending",
      allowedTables,
      permissions,
      createdAt: now,
      updatedAt: now
    };
    if (testOnSave) {
      try {
        const testRes = await runDbEngine({
          action: "test_connection",
          sourceMode: "external",
          timeoutSec: permissions.timeoutSec,
          connection: { host, port, database, schema, sslMode, username, password }
        });
        record.status = "connected";
        record.serverVersion = String(testRes.version || "");
        record.tableCount = Number(testRes.tableCount || 0);
        record.lastChecked = (/* @__PURE__ */ new Date()).toISOString();
        record.lastError = void 0;
      } catch (err) {
        record.status = "error";
        record.lastChecked = (/* @__PURE__ */ new Date()).toISOString();
        record.lastError = err instanceof Error ? err.message : "Falha ao conectar.";
      }
    }
    const existing = readConnectionsFile(sessionDir);
    writeConnectionsFile(sessionDir, [record, ...existing]);
    res.status(201).json({ ok: true, connection: toPublicConnection(record) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao cadastrar conex\xE3o." });
  }
});
api.post("/db/connections/:id/test", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId);
    const list = readConnectionsFile(sessionDir);
    const idx = list.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: "Conex\xE3o n\xE3o encontrada." });
      return;
    }
    const conn = list[idx];
    try {
      const testRes = await runDbEngine({
        action: "test_connection",
        sourceMode: "external",
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn)
      });
      conn.status = "connected";
      conn.serverVersion = String(testRes.version || "");
      conn.tableCount = Number(testRes.tableCount || 0);
      conn.lastChecked = (/* @__PURE__ */ new Date()).toISOString();
      conn.lastError = void 0;
      conn.updatedAt = conn.lastChecked;
      writeConnectionsFile(sessionDir, list);
      res.json({
        ok: true,
        connection: toPublicConnection(conn),
        latencyMs: testRes.latencyMs,
        tableCount: testRes.tableCount,
        version: testRes.version
      });
    } catch (err) {
      conn.status = "error";
      conn.lastChecked = (/* @__PURE__ */ new Date()).toISOString();
      conn.lastError = err instanceof Error ? err.message : "Falha no teste de conex\xE3o.";
      conn.updatedAt = conn.lastChecked;
      writeConnectionsFile(sessionDir, list);
      res.status(400).json({ ok: false, error: conn.lastError, connection: toPublicConnection(conn) });
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro interno." });
  }
});
api.patch("/db/connections/:id/permissions", requireAdminForPrivilegedDbPermissions, (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId);
    const list = readConnectionsFile(sessionDir);
    const conn = list.find((c) => c.id === req.params.id);
    if (!conn) {
      res.status(404).json({ ok: false, error: "Conex\xE3o n\xE3o encontrada." });
      return;
    }
    if (Array.isArray(req.body?.allowedTables)) {
      conn.allowedTables = req.body.allowedTables.filter((t) => typeof t === "string" && t.trim().length > 0).slice(0, 200);
    }
    if (req.body?.permissions) {
      conn.permissions = sanitizeDbPermissions(req.body.permissions);
    }
    conn.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    writeConnectionsFile(sessionDir, list);
    res.json({ ok: true, connection: toPublicConnection(conn) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar permiss\xF5es." });
  }
});
api.delete("/db/connections/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId);
    const list = readConnectionsFile(sessionDir);
    writeConnectionsFile(
      sessionDir,
      list.filter((c) => c.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao remover conex\xE3o." });
  }
});
api.get("/db/schema", async (req, res) => {
  try {
    const sessionId = req.sessionId;
    const sourceType = req.query.sourceType === "external" ? "external" : "dataset";
    const sourceId = typeof req.query.sourceId === "string" ? req.query.sourceId.trim() : "";
    const filterToAllowed = req.query.onlyAuthorized === "true";
    if (sourceType === "external") {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: "Identificador de conex\xE3o inv\xE1lido." });
        return;
      }
      const sessionDir = resolveSessionDir(sessionId);
      const list = readConnectionsFile(sessionDir);
      const conn = list.find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: "Conex\xE3o n\xE3o encontrada." });
        return;
      }
      const out2 = await runDbEngine({
        action: "inspect_schema",
        sourceMode: "external",
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn),
        allowedTables: conn.allowedTables,
        filterToAllowed
      });
      conn.tableCount = Number(out2.schemaInfo?.tableCount || 0);
      conn.status = "connected";
      conn.lastChecked = (/* @__PURE__ */ new Date()).toISOString();
      conn.lastError = void 0;
      writeConnectionsFile(sessionDir, list);
      res.json({ ok: true, schemaInfo: out2.schemaInfo, connection: toPublicConnection(conn) });
      return;
    }
    const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : void 0);
    if (Object.keys(csvMap).length === 0) {
      res.json({
        ok: true,
        schemaInfo: { dialect: "sqlite", schema: "main", tableCount: 0, tables: [], relationships: [] }
      });
      return;
    }
    const out = await runDbEngine({
      action: "inspect_schema",
      sourceMode: "dataset",
      datasetCsvMap: csvMap
    });
    res.json({ ok: true, schemaInfo: out.schemaInfo });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao inspecionar schema." });
  }
});
api.post("/db/sql/validate", async (req, res) => {
  try {
    const sessionId = req.sessionId;
    const sql = typeof req.body?.sql === "string" ? req.body.sql : "";
    const sourceType = req.body?.sourceType === "external" ? "external" : "dataset";
    const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId.trim() : "";
    let allowOnlySelect = true;
    let allowedTables;
    if (sourceType === "external" && SAFE_ID_RE.test(sourceId)) {
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (conn) {
        allowOnlySelect = conn.permissions.allowOnlySelect;
        allowedTables = conn.allowedTables;
      }
    }
    const out = await runDbEngine({
      action: "validate",
      sql,
      allowOnlySelect,
      allowedTables
    });
    res.json({ ok: true, validation: out.validation });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Falha na valida\xE7\xE3o SQL." });
  }
});
api.post("/db/sql/execute", async (req, res) => {
  const sessionId = req.sessionId;
  const sessionDir = resolveSessionDir(sessionId);
  const sql = typeof req.body?.sql === "string" ? req.body.sql.trim() : "";
  const sourceType = req.body?.sourceType === "external" ? "external" : "dataset";
  const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId.trim() : "";
  const params = req.body?.params && typeof req.body.params === "object" ? req.body.params : {};
  const requestedLimit = Number(req.body?.maxRows || 100);
  if (!sql) {
    res.status(400).json({ ok: false, error: "Digite uma consulta SQL para executar." });
    return;
  }
  let sourceName = "Bases da sess\xE3o";
  let dialect = "sqlite";
  let allowOnlySelect = true;
  let maxRows = Math.max(1, Math.min(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100, 500));
  let timeoutSec = 8;
  let allowedTables;
  let payload;
  try {
    if (sourceType === "external") {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: "Selecione uma conex\xE3o v\xE1lida." });
        return;
      }
      const conn = readConnectionsFile(sessionDir).find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: "Conex\xE3o de banco n\xE3o encontrada." });
        return;
      }
      sourceName = conn.name;
      dialect = "postgresql";
      allowOnlySelect = conn.permissions.allowOnlySelect;
      maxRows = Math.min(maxRows, conn.permissions.maxRows);
      timeoutSec = conn.permissions.timeoutSec;
      allowedTables = conn.allowedTables;
      payload = {
        action: "execute",
        sourceMode: "external",
        connection: buildConnectionPayload(conn),
        sql,
        params,
        allowOnlySelect,
        allowedTables,
        maxRows,
        timeoutSec
      };
    } else {
      const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : void 0);
      if (Object.keys(csvMap).length === 0) {
        res.status(400).json({ ok: false, error: "Nenhuma base importada na sess\xE3o. Importe um CSV/XLSX/XLS ou conecte um banco PostgreSQL/Supabase." });
        return;
      }
      sourceName = Object.keys(csvMap).length === 1 ? Object.keys(csvMap)[0] : "Bases da sess\xE3o";
      payload = {
        action: "execute",
        sourceMode: "dataset",
        datasetCsvMap: csvMap,
        sql,
        params,
        allowOnlySelect: true,
        maxRows,
        timeoutSec
      };
    }
    const out = await runDbEngine(payload);
    const entry = {
      id: `sql_${crypto7.randomBytes(6).toString("hex")}`,
      title: sql.replace(/\s+/g, " ").slice(0, 56),
      sourceType,
      sourceId: sourceId || "session",
      sourceName,
      dialect: String(out.dialect || dialect),
      query: String(out.sql || sql),
      columns: out.columns || [],
      rows: out.rows || [],
      rowCount: Number(out.rowCount || 0),
      truncated: Boolean(out.truncated),
      executionMs: Number(out.executionMs || 0),
      executedAt: (/* @__PURE__ */ new Date()).toISOString(),
      status: "success",
      paramsUsed: out.boundParamsUsed || []
    };
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(sessionDir, [entry, ...history]);
    res.json({ ok: true, result: entry, warnings: out.warnings || [] });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Erro ao executar consulta SQL.";
    const failedEntry = {
      id: `sql_${crypto7.randomBytes(6).toString("hex")}`,
      title: sql.replace(/\s+/g, " ").slice(0, 56),
      sourceType,
      sourceId: sourceId || "session",
      sourceName,
      dialect,
      query: sql,
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs: 0,
      executedAt: (/* @__PURE__ */ new Date()).toISOString(),
      status: "error",
      errorMessage: errMsg
    };
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(sessionDir, [failedEntry, ...history]);
    res.status(400).json({
      ok: false,
      error: errMsg,
      validation: err.validation,
      result: failedEntry
    });
  }
});
api.post("/db/sql/generate", async (req, res) => {
  const sessionId = req.sessionId;
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const sourceType = req.body?.sourceType === "external" ? "external" : "dataset";
  const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId.trim() : "";
  if (!question) {
    res.status(400).json({ ok: false, error: "Descreva em portugu\xEAs a consulta SQL desejada." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    let schemaInfo;
    let dialect = "sqlite";
    let maxRows = 100;
    if (sourceType === "external") {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: "Selecione uma conex\xE3o v\xE1lida." });
        return;
      }
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: "Conex\xE3o n\xE3o encontrada." });
        return;
      }
      if (!conn.permissions.allowAiAccess) {
        res.status(403).json({ ok: false, error: "O acesso da IA est\xE1 desativado nas permiss\xF5es desta conex\xE3o." });
        return;
      }
      dialect = "postgresql";
      maxRows = conn.permissions.maxRows;
      const schemaOut = await runDbEngine({
        action: "inspect_schema",
        sourceMode: "external",
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn),
        allowedTables: conn.allowedTables,
        filterToAllowed: true
        // Envia SOMENTE tabelas autorizadas para a IA!
      });
      schemaInfo = schemaOut.schemaInfo || {};
    } else {
      const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : void 0);
      if (Object.keys(csvMap).length === 0) {
        res.status(400).json({ ok: false, error: "Importe uma base de dados ou conecte um banco antes de gerar SQL com IA." });
        return;
      }
      const schemaOut = await runDbEngine({
        action: "inspect_schema",
        sourceMode: "dataset",
        datasetCsvMap: csvMap
      });
      schemaInfo = schemaOut.schemaInfo || {};
    }
    const generated = await generateSqlWithAi({
      question,
      dialect,
      authorizedSchema: schemaInfo,
      maxRows
    });
    res.json({ ok: true, generated });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
api.post("/db/sql/explain", async (req, res) => {
  const sessionId = req.sessionId;
  const sql = typeof req.body?.sql === "string" ? req.body.sql.trim() : "";
  const sourceType = req.body?.sourceType === "external" ? "external" : "dataset";
  const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId.trim() : "";
  if (!sql) {
    res.status(400).json({ ok: false, error: "Informe a consulta SQL que deseja explicar." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    const dialect = sourceType === "external" ? "postgresql" : "sqlite";
    let allowedTables;
    if (sourceType === "external" && SAFE_ID_RE.test(sourceId)) {
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (conn) allowedTables = conn.allowedTables;
    }
    const validationRes = await runDbEngine({
      action: "validate",
      sql,
      allowOnlySelect: true,
      allowedTables
    });
    const validation = validationRes.validation;
    const explanation = await explainSqlWithAi({
      sql,
      dialect,
      validationWarnings: validation?.warnings
    });
    res.json({ ok: true, explanation, validation });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
api.get("/db/sql/history", (req, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId);
    const history = readSqlHistoryFile(sessionDir);
    res.json({ ok: true, history });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao ler hist\xF3rico." });
  }
});
api.delete("/db/sql/history/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId);
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(
      sessionDir,
      history.filter((h) => h.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao excluir item." });
  }
});
async function validateMetricFormula(sessionId, datasetId, formula) {
  const { csvMap, labelMap } = buildSessionDatasetCsvMap(
    sessionId,
    datasetId && SAFE_ID_RE.test(datasetId) ? datasetId : void 0
  );
  if (Object.keys(csvMap).length === 0) {
    throw new Error("Nenhuma base importada na sess\xE3o para validar a f\xF3rmula da m\xE9trica.");
  }
  const out = await runDbEngine({
    action: "execute",
    sourceMode: "dataset",
    datasetCsvMap: csvMap,
    sql: formula,
    params: {},
    allowOnlySelect: true,
    maxRows: 5,
    timeoutSec: 8
  });
  const tableName = Object.keys(csvMap)[0];
  return {
    snapshot: {
      datasetName: datasetId ? labelMap[tableName] || tableName : "Bases da sess\xE3o",
      tableName,
      columns: out.columns || [],
      rowCount: Number(out.rowCount || 0),
      executedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    preview: {
      columns: out.columns || [],
      rows: (out.rows || []).slice(0, 5),
      rowCount: Number(out.rowCount || 0),
      truncated: Boolean(out.truncated)
    }
  };
}
function metricActor(req) {
  return req.authUser ? `user:${req.authUser.uid}` : `session:${req.sessionId}`;
}
api.get("/metrics", async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === "true";
    const metrics = await metricStore.list(includeArchived);
    res.json({ ok: true, metrics });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao listar m\xE9tricas." });
  }
});
api.post("/metrics/resolve", async (req, res) => {
  try {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question) {
      res.status(400).json({ ok: false, error: "Informe a pergunta para resolver m\xE9tricas." });
      return;
    }
    res.json({ ok: true, matches: await metricStore.matches(question) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao resolver m\xE9tricas." });
  }
});
api.get("/metrics/:id", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const metric = await metricStore.get(req.params.id);
    if (!metric) {
      res.status(404).json({ ok: false, error: "M\xE9trica n\xE3o encontrada." });
      return;
    }
    res.json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao carregar m\xE9trica." });
  }
});
api.post("/metrics", async (req, res) => {
  try {
    const input = sanitizeMetricInput(req.body);
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { snapshot } = await validateMetricFormula(req.sessionId, datasetId, input.formula);
    const metric = await metricStore.create(input, metricActor(req), snapshot);
    res.status(201).json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao criar m\xE9trica." });
  }
});
api.put("/metrics/:id", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const input = sanitizeMetricInput(req.body);
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { snapshot } = await validateMetricFormula(req.sessionId, datasetId, input.formula);
    const metric = await metricStore.update(req.params.id, input, metricActor(req), snapshot);
    res.json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao atualizar m\xE9trica.";
    res.status(/não encontrada/i.test(message) ? 404 : 400).json({ ok: false, error: message });
  }
});
api.post("/metrics/:id/archive", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const metric = await metricStore.archive(req.params.id);
    res.json({ ok: true, metric });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao arquivar m\xE9trica.";
    res.status(/não encontrada/i.test(message) ? 404 : 400).json({ ok: false, error: message });
  }
});
api.post("/metrics/:id/validate", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const metric = await metricStore.get(req.params.id);
    if (!metric) {
      res.status(404).json({ ok: false, error: "M\xE9trica n\xE3o encontrada." });
      return;
    }
    const version = currentMetricVersion(metric);
    if (!version) {
      res.status(400).json({ ok: false, error: "M\xE9trica sem vers\xE3o vigente." });
      return;
    }
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const result = await validateMetricFormula(req.sessionId, datasetId, version.formula);
    res.json({ ok: true, metricId: metric.id, version: version.version, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "F\xF3rmula inv\xE1lida." });
  }
});
function canReviewCorrection(req, correction) {
  if (req.authUser) return true;
  return correction.createdBy === `session:${req.sessionId}`;
}
api.get("/corrections", async (req, res) => {
  try {
    const raw = typeof req.query.status === "string" ? req.query.status : "";
    const status = ["pending", "approved", "rejected"].includes(raw) ? raw : void 0;
    res.json({ ok: true, corrections: await correctionMemory.list(status) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao listar corre\xE7\xF5es." });
  }
});
api.get("/corrections/export", async (_req, res) => {
  try {
    const examples = await correctionMemory.exportApproved();
    res.json({ ok: true, count: examples.length, examples });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao exportar corre\xE7\xF5es." });
  }
});
api.post("/corrections", async (req, res) => {
  try {
    const input = sanitizeCorrectionInput(req.body);
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { snapshot } = await validateMetricFormula(req.sessionId, datasetId, input.correctedSql);
    const correction = await correctionMemory.submit(
      {
        ...input,
        schemaColumns: input.schemaColumns?.length ? input.schemaColumns : snapshot.columns,
        datasetName: input.datasetName || snapshot.datasetName
      },
      metricActor(req),
      {
        datasetName: snapshot.datasetName,
        columns: snapshot.columns,
        rowCount: snapshot.rowCount,
        executedAt: snapshot.executedAt
      }
    );
    res.status(201).json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao registrar corre\xE7\xE3o." });
  }
});
api.post("/corrections/:id/approve", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const existing = await correctionMemory.get(req.params.id);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Corre\xE7\xE3o n\xE3o encontrada." });
      return;
    }
    if (!canReviewCorrection(req, existing)) {
      res.status(403).json({ ok: false, error: "Apenas Analista/Administrador (ou o autor da sess\xE3o) podem aprovar corre\xE7\xF5es." });
      return;
    }
    const note = typeof req.body?.note === "string" ? req.body.note : void 0;
    const correction = await correctionMemory.review(req.params.id, "approved", metricActor(req), note);
    res.json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao aprovar corre\xE7\xE3o." });
  }
});
api.post("/corrections/:id/reject", async (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const existing = await correctionMemory.get(req.params.id);
    if (!existing) {
      res.status(404).json({ ok: false, error: "Corre\xE7\xE3o n\xE3o encontrada." });
      return;
    }
    if (!canReviewCorrection(req, existing)) {
      res.status(403).json({ ok: false, error: "Apenas Analista/Administrador (ou o autor da sess\xE3o) podem rejeitar corre\xE7\xF5es." });
      return;
    }
    const note = typeof req.body?.note === "string" ? req.body.note : void 0;
    const correction = await correctionMemory.review(req.params.id, "rejected", metricActor(req), note);
    res.json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao rejeitar corre\xE7\xE3o." });
  }
});
api.get("/chat/feedback", (req, res) => {
  try {
    const feedback = sessionMetadataCache.get(
      req.sessionId,
      "feedback",
      {}
    );
    res.json({ ok: true, feedback });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao ler feedback." });
  }
});
api.post("/chat/feedback", async (req, res) => {
  const sessionId = req.sessionId;
  const chatSessionId = typeof req.body?.chatSessionId === "string" ? req.body.chatSessionId.trim() : "";
  const messageId = typeof req.body?.messageId === "string" ? req.body.messageId.trim() : "";
  const rating = req.body?.rating === "correct" ? "correct" : req.body?.rating === "incorrect" ? "incorrect" : "";
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1e3) : "";
  const correctedSql = typeof req.body?.correctedSql === "string" ? req.body.correctedSql.trim() : "";
  const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  if (!SAFE_ID_RE.test(chatSessionId) || !SAFE_ID_RE.test(messageId) || !rating) {
    res.status(400).json({ ok: false, error: "Informe conversa, mensagem e avalia\xE7\xE3o (correta/incorreta)." });
    return;
  }
  try {
    const chat = readSessionChats(sessionId).find((s) => s.id === chatSessionId);
    if (!chat) {
      res.status(404).json({ ok: false, error: "Conversa n\xE3o encontrada nesta sess\xE3o." });
      return;
    }
    const messageIndex = chat.messages.findIndex((m) => m.id === messageId && m.role === "assistant");
    if (messageIndex === -1) {
      res.status(404).json({ ok: false, error: "Resposta do agente n\xE3o encontrada nesta conversa." });
      return;
    }
    const userQuestion = [...chat.messages.slice(0, messageIndex)].reverse().find((m) => m.role === "user")?.content || chat.title;
    let correction = null;
    if (rating === "incorrect" && correctedSql) {
      const { snapshot } = await validateMetricFormula(sessionId, datasetId, correctedSql);
      correction = await correctionMemory.submit(
        {
          question: userQuestion,
          correctedSql,
          schemaColumns: snapshot.columns,
          datasetName: snapshot.datasetName,
          notes: note,
          sourceChatId: chatSessionId,
          sourceMessageId: messageId
        },
        metricActor(req),
        {
          datasetName: snapshot.datasetName,
          columns: snapshot.columns,
          rowCount: snapshot.rowCount,
          executedAt: snapshot.executedAt
        }
      );
    }
    const feedbackMap = sessionMetadataCache.get(
      sessionId,
      "feedback",
      {}
    );
    const entry = {
      messageId,
      chatSessionId,
      rating,
      note: note || void 0,
      correctionId: correction?.id,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      createdBy: metricActor(req)
    };
    feedbackMap[messageId] = entry;
    const trimmed = Object.fromEntries(
      Object.entries(feedbackMap).sort((a, b) => b[1].createdAt.localeCompare(a[1].createdAt)).slice(0, 200)
    );
    sessionMetadataCache.set(sessionId, "feedback", trimmed);
    res.json({ ok: true, feedback: entry, correction });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao registrar feedback da resposta."
    });
  }
});
function readPythonHistory(sessionId) {
  return sessionMetadataCache.get(sessionId, "python_history", []);
}
function writePythonHistory(sessionId, list) {
  sessionMetadataCache.set(sessionId, "python_history", list.slice(0, 40));
}
function runPythonSandboxSubprocess(payload, timeoutMs = 15e3) {
  return new Promise((resolve, reject) => {
    const csvPath = typeof payload.currentCsv === "string" ? payload.currentCsv : void 0;
    const isolated = SANDBOX_ISOLATION === "bubblewrap" ? buildSandboxCommand({
      scriptPath: PYTHON_SANDBOX_SCRIPT,
      csvPath,
      pythonExecutable: PYTHON_RUNTIME.executable,
      pythonPrefix: PYTHON_RUNTIME.prefix
    }) : { command: "python3", args: [PYTHON_SANDBOX_SCRIPT] };
    const sandboxPayload = SANDBOX_ISOLATION === "bubblewrap" && csvPath ? { ...payload, currentCsv: SANDBOX_CSV_DEST } : payload;
    const child = execFile3(
      isolated.command,
      isolated.args,
      {
        timeout: timeoutMs,
        maxBuffer: 15 * 1024 * 1024,
        // Ambiente mínimo sem segredos (sem GEMINI_API_KEY, SESSION_SECRET, etc.)
        env: getSanitizedPythonEnv()
      },
      (err, stdout, stderr) => {
        if (err) {
          if (err.killed) {
            resolve({
              ok: false,
              error: "Tempo m\xE1ximo de execu\xE7\xE3o do sandbox excedido.",
              blocked: false,
              securityViolations: [],
              stdout: "",
              tables: [],
              charts: [],
              metrics: [],
              executionMs: timeoutMs
            });
            return;
          }
          let msg = "Falha ao iniciar processo isolado Python.";
          if (stderr) {
            try {
              const p = JSON.parse(stderr.trim());
              if (p?.error) msg = String(p.error);
            } catch {
              msg = stderr.trim().slice(0, 300) || msg;
            }
          }
          reject(new Error(msg));
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          resolve(parsed);
        } catch {
          reject(new Error("Resposta inv\xE1lida retornada pelo sandbox Python."));
        }
      }
    );
    child.stdin?.write(JSON.stringify(sandboxPayload));
    child.stdin?.end();
  });
}
api.post("/python/validate", async (req, res) => {
  try {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const out = await runPythonSandboxSubprocess({ action: "validate", code }, 3e4);
    res.json(out);
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao validar c\xF3digo." });
  }
});
api.post("/python/execute", async (req, res) => {
  const sessionId = req.sessionId;
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 120) : "Execu\xE7\xE3o Python";
  const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  const aiGenerated = Boolean(req.body?.aiGenerated);
  const aiExplanation = typeof req.body?.aiExplanation === "string" ? req.body.aiExplanation.slice(0, 1200) : void 0;
  const timeoutSec = Math.max(2, Math.min(Number(req.body?.timeoutSec || 8), 12));
  if (!code.trim()) {
    res.status(400).json({ ok: false, error: "Digite o c\xF3digo Python antes de executar." });
    return;
  }
  let currentCsv;
  let datasetName;
  try {
    if (datasetId) {
      if (!SAFE_ID_RE.test(datasetId)) {
        res.status(400).json({ ok: false, error: "Identificador de base inv\xE1lido." });
        return;
      }
      const dir = resolveDatasetDir(sessionId, datasetId);
      const meta = readDatasetMeta(dir);
      if (meta && meta.sessionId === sessionId) {
        currentCsv = path14.join(dir, "current.csv");
        datasetName = meta.name;
      }
    }
    const out = await runPythonSandboxSubprocess(
      {
        action: "execute",
        code,
        currentCsv,
        timeoutSec
      },
      // O alarme interno do sandbox já limita a execução do código a timeoutSec.
      // Este timeout externo é apenas um backstop e precisa cobrir a inicialização
      // do Python + import de pandas/numpy/scipy + leitura do CSV (lenta em CPU limitada).
      timeoutSec * 1e3 + 45e3
    );
    const runRecord = {
      id: `py_${crypto7.randomBytes(6).toString("hex")}`,
      title,
      datasetId: datasetId || void 0,
      datasetName,
      code,
      aiGenerated,
      aiExplanation,
      status: out.blocked ? "blocked" : out.ok ? "completed" : "error",
      stdout: String(out.stdout || ""),
      error: out.error ? String(out.error) : void 0,
      securityViolations: Array.isArray(out.securityViolations) ? out.securityViolations : [],
      tables: Array.isArray(out.tables) ? out.tables : [],
      charts: Array.isArray(out.charts) ? out.charts : [],
      metrics: Array.isArray(out.metrics) ? out.metrics : [],
      executionMs: Number(out.executionMs || 0),
      executedAt: (/* @__PURE__ */ new Date()).toISOString(),
      limits: out.limits || void 0,
      versions: out.versions || void 0
    };
    const hist = readPythonHistory(sessionId);
    writePythonHistory(sessionId, [runRecord, ...hist]);
    res.json({ ok: true, run: runRecord });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao executar sandbox Python." });
  }
});
api.post("/python/generate", async (req, res) => {
  const sessionId = req.sessionId;
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  if (!prompt) {
    res.status(400).json({ ok: false, error: "Descreva a an\xE1lise Python desejada." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta } = loadSessionDatasetForAgent(sessionId, datasetId);
    const generated = await generatePythonAnalysisCode({
      prompt,
      datasetMeta: datasetMeta ? { name: datasetMeta.name, geminiContext: datasetMeta.geminiContext } : null
    });
    res.json({ ok: true, generated });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
api.get("/python/history", (req, res) => {
  try {
    res.json({ ok: true, history: readPythonHistory(req.sessionId) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao ler hist\xF3rico Python." });
  }
});
api.delete("/python/history/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const list = readPythonHistory(req.sessionId);
    writePythonHistory(
      req.sessionId,
      list.filter((r) => r.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : "Erro ao excluir item." });
  }
});
async function runBiEngine(action, payload) {
  const currentCsv = typeof payload.currentCsv === "string" ? payload.currentCsv : "";
  let cacheKey = null;
  if (currentCsv) {
    const { currentCsv: _csvPath, ...cachePayload } = payload;
    cacheKey = hashCacheKey(`bi:${action}`, {
      path: currentCsv,
      signature: fileSignature(currentCsv),
      payload: cachePayload
    });
    const cached = resultCache.get(cacheKey);
    if (cached) return cached;
  }
  const parsed = await pythonWorkers.call(
    "bi",
    { ...payload, action },
    3e4,
    "O c\xE1lculo de BI excedeu o tempo limite. Reduza o volume de dados ou simplifique a consulta."
  );
  if (!parsed.ok || !parsed.result) {
    throw new Error(parsed.error || "Erro retornado pelo motor de BI.");
  }
  const ttlMs = action === "insights" ? BI_INSIGHTS_CACHE_TTL_MS : action === "scenario" ? BI_SCENARIO_CACHE_TTL_MS : BI_CACHE_TTL_MS;
  if (cacheKey) resultCache.set(cacheKey, parsed.result, ttlMs);
  return parsed.result;
}
function readBiDashboards(sessionId) {
  return sessionMetadataCache.get(sessionId, "bi_dashboards", []);
}
function writeBiDashboards(sessionId, list) {
  sessionMetadataCache.set(sessionId, "bi_dashboards", list.slice(0, 30));
}
function resolveCurrentCsvForBi(sessionId, datasetId) {
  if (!datasetId || !SAFE_ID_RE.test(datasetId)) {
    throw new Error("Selecione uma base de dados importada v\xE1lida.");
  }
  const dir = resolveDatasetDir(sessionId, datasetId);
  const currentCsv = path14.join(dir, "current.csv");
  const meta = readDatasetMeta(dir);
  if (!meta || meta.sessionId !== sessionId || !fs14.existsSync(currentCsv)) {
    throw new Error("Base de dados n\xE3o encontrada nesta sess\xE3o.");
  }
  const profile = meta.profile;
  return {
    currentCsv,
    datasetMeta: {
      id: meta.id,
      name: meta.name,
      geminiContext: profile?.geminiContext || {}
    }
  };
}
api.post("/bi/overview", async (req, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const config = req.body?.config && typeof req.body.config === "object" ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
    const overview = await runBiEngine("overview", { currentCsv, config, filters });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, overview });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar indicadores do dashboard."
    });
  }
});
api.post("/bi/chart", async (req, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { currentCsv } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const spec = req.body?.spec && typeof req.body.spec === "object" ? req.body.spec : {};
    const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
    const chart = await runBiEngine("chart", { currentCsv, spec, filters });
    res.json({ ok: true, chart });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar gr\xE1fico personalizado."
    });
  }
});
api.post("/bi/decompose", async (req, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const config = req.body?.config && typeof req.body.config === "object" ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
    const targetPeriod = typeof req.body?.targetPeriod === "string" ? req.body.targetPeriod.trim() : "";
    const comparisonPeriod = typeof req.body?.comparisonPeriod === "string" ? req.body.comparisonPeriod.trim() : "";
    if (!targetPeriod || !comparisonPeriod) {
      res.status(400).json({ ok: false, error: "Informe os per\xEDodos alvo e de compara\xE7\xE3o." });
      return;
    }
    const decomposition = await runBiEngine("decompose", {
      currentCsv,
      config,
      filters,
      targetPeriod,
      comparisonPeriod
    });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, decomposition });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao decompor a varia\xE7\xE3o entre per\xEDodos."
    });
  }
});
var INSIGHTS_CACHE_TTL_MS = 30 * 60 * 1e3;
var INSIGHTS_CACHE_MAX_ENTRIES = 8;
api.post("/bi/insights", async (req, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const config = req.body?.config && typeof req.body.config === "object" ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
    const cacheKey = crypto7.createHash("sha256").update(fileSignature(currentCsv)).update(JSON.stringify({ config, filters })).digest("hex");
    const cache = sessionMetadataCache.get(
      req.sessionId,
      "insights",
      {}
    );
    const hit = cache[cacheKey];
    if (hit && Date.now() - hit.generatedAt < INSIGHTS_CACHE_TTL_MS) {
      res.json({
        ok: true,
        datasetName: datasetMeta.name,
        datasetId: datasetMeta.id,
        cached: true,
        generatedAt: new Date(hit.generatedAt).toISOString(),
        insights: hit.result
      });
      return;
    }
    const result = await runBiEngine("insights", { currentCsv, config, filters });
    const entries = Object.entries(cache).filter(([key]) => key !== cacheKey).sort((a, b) => b[1].generatedAt - a[1].generatedAt).slice(0, INSIGHTS_CACHE_MAX_ENTRIES - 1);
    const nextCache = Object.fromEntries(entries);
    nextCache[cacheKey] = {
      key: cacheKey,
      datasetId: datasetMeta.id,
      generatedAt: Date.now(),
      result
    };
    sessionMetadataCache.set(req.sessionId, "insights", nextCache);
    res.json({
      ok: true,
      datasetName: datasetMeta.name,
      datasetId: datasetMeta.id,
      cached: false,
      generatedAt: new Date(nextCache[cacheKey].generatedAt).toISOString(),
      insights: result
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar insights da base."
    });
  }
});
api.post("/bi/scenario", async (req, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const config = req.body?.config && typeof req.body.config === "object" ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
    const scenarios = Array.isArray(req.body?.scenarios) ? req.body.scenarios.slice(0, 5) : [];
    if (scenarios.length === 0) {
      res.status(400).json({ ok: false, error: "Informe ao menos um cen\xE1rio para simular." });
      return;
    }
    const scenario = await runBiEngine("scenario", { currentCsv, config, filters, scenarios });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, scenario });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao simular cen\xE1rios sobre a base."
    });
  }
});
api.post("/bi/ai-chart", async (req, res) => {
  const sessionId = req.sessionId;
  const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const filters = req.body?.filters && typeof req.body.filters === "object" ? req.body.filters : {};
  if (!question) {
    res.status(400).json({ ok: false, error: "Descreva a visualiza\xE7\xE3o ou pergunta desejada." });
    return;
  }
  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }
  chatActiveRequests.add(sessionId);
  try {
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(sessionId, datasetId);
    const overview = await runBiEngine("overview", { currentCsv, filters: {}, config: {} });
    const recommendation = await recommendChartWithAi({
      question,
      datasetName: datasetMeta.name,
      schema: overview.schema,
      geminiContext: datasetMeta.geminiContext
    });
    const chart = await runBiEngine("chart", {
      currentCsv,
      spec: recommendation,
      filters
    });
    res.json({ ok: true, recommendation, chart });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});
api.get("/bi/dashboards", (req, res) => {
  try {
    res.json({ ok: true, dashboards: readBiDashboards(req.sessionId) });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao carregar dashboards salvos."
    });
  }
});
api.post("/bi/dashboards", (req, res) => {
  try {
    const body = req.body;
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "";
    const datasetId = typeof body?.datasetId === "string" ? body.datasetId.trim() : "";
    if (!title) {
      res.status(400).json({ ok: false, error: "Informe um t\xEDtulo para o dashboard personalizado." });
      return;
    }
    const { datasetMeta } = resolveCurrentCsvForBi(req.sessionId, datasetId);
    const rawWidgets = Array.isArray(body?.widgets) ? body.widgets.slice(0, 12) : [];
    const allowedTypes = /* @__PURE__ */ new Set(["bar", "line", "pie", "scatter", "histogram", "area", "heatmap", "comparison"]);
    const allowedAggs = /* @__PURE__ */ new Set(["sum", "mean", "median", "max", "min", "count"]);
    const widgets = rawWidgets.filter((w) => Boolean(w && typeof w === "object")).map((w) => ({
      id: typeof w.id === "string" && SAFE_ID_RE.test(w.id) ? w.id : `wdg_${crypto7.randomBytes(6).toString("hex")}`,
      title: typeof w.title === "string" ? w.title.trim().slice(0, 120) : "Gr\xE1fico",
      chartType: typeof w.chartType === "string" && allowedTypes.has(w.chartType) ? w.chartType : "bar",
      xCol: typeof w.xCol === "string" ? w.xCol.slice(0, 120) : void 0,
      yCol: typeof w.yCol === "string" ? w.yCol.slice(0, 120) : void 0,
      seriesCol: typeof w.seriesCol === "string" ? w.seriesCol.slice(0, 120) : void 0,
      agg: typeof w.agg === "string" && allowedAggs.has(w.agg) ? w.agg : "sum",
      limit: Math.max(3, Math.min(Number(w.limit) || 12, 24)),
      aiRationale: typeof w.aiRationale === "string" ? w.aiRationale.slice(0, 600) : void 0,
      question: typeof w.question === "string" ? w.question.slice(0, 240) : void 0
    }));
    const existingId = typeof body?.id === "string" && SAFE_ID_RE.test(body.id) ? body.id : "";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: existingId || `bid_${crypto7.randomBytes(6).toString("hex")}`,
      title,
      description: typeof body?.description === "string" ? body.description.trim().slice(0, 300) : "",
      datasetId: datasetMeta.id,
      datasetName: datasetMeta.name,
      widgets,
      updatedAt: now
    };
    const list = readBiDashboards(req.sessionId);
    const next = [record, ...list.filter((d) => d.id !== record.id)];
    writeBiDashboards(req.sessionId, next);
    res.status(201).json({ ok: true, dashboard: record, dashboards: next });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao salvar dashboard personalizado."
    });
  }
});
api.delete("/bi/dashboards/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const list = readBiDashboards(req.sessionId);
    const next = list.filter((d) => d.id !== req.params.id);
    writeBiDashboards(req.sessionId, next);
    res.json({ ok: true, dashboards: next });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao excluir dashboard."
    });
  }
});
function readExecutiveReports(sessionId) {
  return sessionMetadataCache.get(sessionId, "reports", []);
}
function writeExecutiveReports(sessionId, list) {
  sessionMetadataCache.set(sessionId, "reports", list.slice(0, 40));
}
function formatBrNumber(v) {
  if (typeof v !== "number" || Number.isNaN(v)) return "\u2014";
  if (Math.abs(v - Math.round(v)) < 1e-9) {
    return Math.round(v).toLocaleString("pt-BR");
  }
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function buildReportTablesFromOverview(overview, profile) {
  const tables = [];
  const charts = overview.charts || {};
  if (charts.categoryBar?.data?.length) {
    const total = charts.categoryBar.data.reduce((s, p) => s + (Number(p.primary) || 0), 0);
    tables.push({
      title: `Desempenho \u2014 ${charts.categoryBar.title || "Por categoria"}`,
      columns: ["Categoria", charts.categoryBar.primaryLabel || "Valor", "Participa\xE7\xE3o (%)"],
      rows: charts.categoryBar.data.map((p) => [
        p.label,
        Number(p.primary) || 0,
        total > 0 ? Number((Number(p.primary) / total * 100).toFixed(2)) : 0
      ])
    });
  }
  if (charts.comparison?.data?.length && charts.comparison.seriesKeys?.length) {
    const keys = charts.comparison.seriesKeys;
    tables.push({
      title: charts.comparison.title || "Tabela comparativa",
      columns: ["Grupo", ...keys],
      rows: charts.comparison.data.map((row) => [
        String(row.label),
        ...keys.map((k) => Number(row[k] ?? 0))
      ])
    });
  }
  if (charts.regionPie?.data?.length) {
    const total = charts.regionPie.data.reduce((s, p) => s + (Number(p.primary) || 0), 0);
    tables.push({
      title: `Participa\xE7\xE3o \u2014 ${charts.regionPie.title || "Por regi\xE3o"}`,
      columns: ["Regi\xE3o", charts.regionPie.primaryLabel || "Valor", "Participa\xE7\xE3o (%)"],
      rows: charts.regionPie.data.map((p) => [
        p.label,
        Number(p.primary) || 0,
        total > 0 ? Number((Number(p.primary) / total * 100).toFixed(2)) : 0
      ])
    });
  }
  const numStats = Array.isArray(profile.numericStats) ? profile.numericStats : [];
  if (numStats.length > 0) {
    tables.push({
      title: "Estat\xEDsticas descritivas das colunas num\xE9ricas",
      columns: ["Coluna", "Contagem", "M\xE9dia", "Mediana", "Desvio padr\xE3o", "M\xEDnimo", "M\xE1ximo"],
      rows: numStats.slice(0, 12).map((s) => [
        String(s.column ?? ""),
        Number(s.count ?? 0),
        Number(s.mean ?? 0),
        Number(s.median ?? 0),
        Number(s.std ?? 0),
        Number(s.min ?? 0),
        Number(s.max ?? 0)
      ])
    });
  }
  return tables;
}
function buildFactualNarrative(datasetInfo, overview) {
  const kpis = overview.kpis || {};
  const trend = kpis.trend || {};
  const top = kpis.topPerformer || null;
  const anomalies = overview.anomalies || {};
  const rowCount = Number(datasetInfo.rowCount ?? 0);
  const confidenceLevel = rowCount < 30 || !trend.available ? "limitada" : rowCount < 100 ? "moderada" : "alta";
  const findings = [
    `Base analisada com ${formatBrNumber(rowCount)} registros e ${formatBrNumber(Number(datasetInfo.columnCount ?? 0))} colunas (qualidade estrutural: ${formatBrNumber(Number(datasetInfo.qualityScore ?? 0))}%).`
  ];
  if (kpis.metricColumn && typeof kpis.metricSum === "number") {
    findings.push(
      `Soma total de "${String(kpis.metricColumn)}": ${formatBrNumber(kpis.metricSum)} (m\xE9dia ${formatBrNumber(kpis.metricAvg)} e mediana ${formatBrNumber(kpis.metricMedian)}).`
    );
  }
  if (top?.name) {
    findings.push(
      `Maior participa\xE7\xE3o em ${top.dimension || "categoria"}: "${top.name}" com ${formatBrNumber(top.value)} (${formatBrNumber(top.sharePct)}%).`
    );
  }
  if (trend.available) {
    findings.push(
      `Comportamento temporal classificado como "${String(trend.direction)}" com varia\xE7\xE3o acumulada de ${formatBrNumber(trend.growthPct)}%.`
    );
  }
  if (anomalies.available) {
    findings.push(
      `Foram identificados ${Number(anomalies.iqrCount ?? 0)} registro(s) fora da faixa IQR (${Number(anomalies.zScoreCount ?? 0)} com Z-score > 3) em "${anomalies.column}".`
    );
  }
  return {
    executiveSummary: findings.slice(0, 3).join(" "),
    comparisonsSummary: top?.name ? `Entre os grupos analisados, "${top.name}" lidera com ${formatBrNumber(top.value)} (${formatBrNumber(top.sharePct)}% do total exibido).` : "N\xE3o h\xE1 colunas categ\xF3ricas suficientes para gerar compara\xE7\xF5es entre grupos.",
    trendsSummary: trend.available ? `Ao longo de ${Number(trend.periodsCount ?? 0)} per\xEDodos, a s\xE9rie apresenta tend\xEAncia de ${String(trend.direction)} (${formatBrNumber(trend.growthPct)}% do in\xEDcio ao fim).` : "A base n\xE3o possui coluna temporal suficiente para calcular tend\xEAncia estat\xEDstica.",
    anomaliesSummary: anomalies.available ? `${Number(anomalies.iqrCount ?? 0)} ponto(s) fora da faixa esperada (IQR) em "${anomalies.column}" (${Number(anomalies.zScoreCount ?? 0)} com Z-score > 3).` : "N\xE3o h\xE1 valores num\xE9ricos suficientes para detec\xE7\xE3o de anomalias.",
    keyFindings: findings,
    conclusions: "S\xEDntese objetiva produzida a partir dos c\xE1lculos estat\xEDsticos reais da base (sem narrativa gerada por IA). Recomenda-se revisar os valores at\xEDpicos e validar eventuais causas de neg\xF3cio antes de decis\xF5es estrat\xE9gicas.",
    recommendations: [
      "Revisar as anomalias listadas na tabela para diferenciar erros de registro de picos reais de opera\xE7\xE3o.",
      rowCount < 30 ? "Ampliar o volume de registros antes de extrapolar conclus\xF5es de longo prazo." : "Acompanhar a evolu\xE7\xE3o dos principais segmentos nos pr\xF3ximos fechamentos."
    ],
    confidenceLevel,
    dataLimitations: rowCount < 30 ? `Amostra reduzida (${rowCount} registros): os resultados devem ser interpretados como ind\xEDcios preliminares.` : !trend.available ? "Aus\xEAncia de s\xE9rie temporal suficiente impede avaliar sazonalidade ou tend\xEAncias de per\xEDodo." : "An\xE1lise restrita \xE0s colunas dispon\xEDveis na base importada; fatores externos n\xE3o est\xE3o inclu\xEDdos."
  };
}
async function runReportExporter(format, reportPayload, outputPath) {
  const parsed = await pythonWorkers.call(
    "report",
    { ...reportPayload, _workerFormat: format, _workerOutput: outputPath },
    35e3,
    "A gera\xE7\xE3o do relat\xF3rio excedeu o tempo limite."
  );
  if (!parsed.ok) {
    throw new Error(parsed.error || `Falha ao exportar relat\xF3rio em ${format.toUpperCase()}.`);
  }
  return { ok: true, sizeBytes: Number(parsed.sizeBytes || 0) };
}
api.get("/reports", (req, res) => {
  try {
    res.json({ ok: true, reports: readExecutiveReports(req.sessionId) });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao listar relat\xF3rios."
    });
  }
});
api.post("/reports/generate", async (req, res) => {
  const sessionId = req.sessionId;
  const datasetId = typeof req.body?.datasetId === "string" ? req.body.datasetId.trim() : "";
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 140) : "";
  const category = typeof req.body?.category === "string" ? req.body.category.trim().slice(0, 80) : "An\xE1lise Executiva";
  const author = typeof req.body?.author === "string" ? req.body.author.trim().slice(0, 80) : "DATA AI AGENT";
  const extraInstructions = typeof req.body?.extraInstructions === "string" ? req.body.extraInstructions.trim().slice(0, 400) : "";
  const useAi = req.body?.useAi !== false;
  if (!title) {
    res.status(400).json({ ok: false, error: "Informe um t\xEDtulo para o relat\xF3rio executivo." });
    return;
  }
  if (useAi) {
    const limitCheck = checkChatRateLimit(sessionId);
    if (!limitCheck.ok) {
      res.status(429).json({ ok: false, error: limitCheck.error });
      return;
    }
    chatActiveRequests.add(sessionId);
  }
  try {
    const dir = resolveDatasetDir(sessionId, datasetId);
    const meta = readDatasetMeta(dir);
    const currentCsv = path14.join(dir, "current.csv");
    if (!meta || meta.sessionId !== sessionId || !fs14.existsSync(currentCsv)) {
      res.status(404).json({ ok: false, error: "Base de dados n\xE3o encontrada nesta sess\xE3o." });
      return;
    }
    const profile = meta.profile || {};
    const overview = await runBiEngine("overview", { currentCsv, config: {}, filters: {} });
    const tables = buildReportTablesFromOverview(overview, profile);
    const datasetInfo = {
      id: meta.id,
      name: meta.name,
      originalFileName: meta.originalFileName,
      sourceType: meta.sourceType,
      sizeLabel: meta.sizeLabel,
      rowCount: Number(profile.rowCount ?? 0),
      columnCount: Number(profile.columnCount ?? 0),
      qualityScore: Number(profile.qualityScore ?? 0),
      duplicateRowCount: Number(profile.duplicateRowCount ?? 0),
      totalNullCount: Number(profile.totalNullCount ?? 0)
    };
    const narrative = useAi ? await generateExecutiveNarrative({
      title,
      category,
      datasetName: meta.name,
      datasetInfo,
      overview: {
        kpis: overview.kpis,
        anomalies: overview.anomalies,
        activeConfig: overview.activeConfig,
        topTables: tables.slice(0, 3)
      },
      extraInstructions
    }) : buildFactualNarrative(datasetInfo, overview);
    const kpis = overview.kpis || {};
    const top = kpis.topPerformer || null;
    const trend = kpis.trend || {};
    const metrics = [
      {
        label: "Registros analisados",
        value: formatBrNumber(Number(kpis.totalRows ?? datasetInfo.rowCount)),
        delta: `${datasetInfo.columnCount} colunas`
      },
      {
        label: kpis.isRevenueMetric ? "Faturamento total" : "Soma da m\xE9trica",
        value: typeof kpis.metricSum === "number" ? formatBrNumber(kpis.metricSum) : "\u2014",
        delta: kpis.metricColumn ? `m\xE9dia ${formatBrNumber(kpis.metricAvg)}` : "sem coluna num\xE9rica"
      },
      {
        label: "Qualidade da base",
        value: `${formatBrNumber(datasetInfo.qualityScore)}%`,
        delta: `${datasetInfo.totalNullCount} nulos \xB7 ${datasetInfo.duplicateRowCount} dup.`
      },
      {
        label: "Tend\xEAncia",
        value: trend.available ? String(trend.direction) : "N/D",
        delta: trend.available && typeof trend.growthPct === "number" ? `${trend.growthPct >= 0 ? "+" : ""}${formatBrNumber(trend.growthPct)}%` : "sem coluna de data"
      },
      {
        label: "Desempenho l\xEDder",
        value: top?.name || "\u2014",
        delta: top?.sharePct !== void 0 ? `${formatBrNumber(top.sharePct)}% do total` : void 0
      },
      {
        label: "Anomalias (IQR)",
        value: formatBrNumber(Number(kpis.anomaliesCount ?? 0)),
        delta: `${Number(kpis.zScoreAnomaliesCount ?? 0)} com Z-score > 3`
      }
    ];
    const now = /* @__PURE__ */ new Date();
    const analysisDateLabel = now.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
    const record = {
      id: `rep_${crypto7.randomBytes(6).toString("hex")}`,
      title,
      category,
      author,
      datasetId: meta.id,
      datasetName: meta.name,
      datasetInfo,
      createdAt: now.toISOString(),
      analysisDateLabel,
      aiGenerated: useAi,
      metrics,
      tables,
      charts: overview.charts,
      anomalies: overview.anomalies,
      ...narrative
    };
    const list = readExecutiveReports(sessionId);
    const next = [record, ...list];
    writeExecutiveReports(sessionId, next);
    res.status(201).json({ ok: true, report: record, reports: next });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    if (useAi) chatActiveRequests.delete(sessionId);
  }
});
api.get("/reports/:id/export", async (req, res) => {
  const sessionId = req.sessionId;
  const reportId = req.params.id;
  const format = String(req.query.format || "pdf").toLowerCase() === "xlsx" ? "xlsx" : "pdf";
  if (!SAFE_ID_RE.test(reportId)) {
    res.status(400).json({ ok: false, error: "Identificador de relat\xF3rio inv\xE1lido." });
    return;
  }
  const report = readExecutiveReports(sessionId).find((r) => r.id === reportId);
  if (!report) {
    res.status(404).json({ ok: false, error: "Relat\xF3rio n\xE3o encontrado." });
    return;
  }
  const tmpDir = fs14.mkdtempSync(path14.join(os.tmpdir(), "dataai_rep_"));
  const ext = format === "xlsx" ? "xlsx" : "pdf";
  const outPath = path14.join(tmpDir, `relatorio.${ext}`);
  const safeFileName = String(report.title || "relatorio").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "relatorio";
  try {
    await runReportExporter(format, report, outPath);
    const contentType = format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}.${ext}"`);
    res.send(fs14.readFileSync(outPath));
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao exportar relat\xF3rio."
    });
  } finally {
    fs14.rmSync(tmpDir, { recursive: true, force: true });
  }
});
api.delete("/reports/:id", (req, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: "Identificador inv\xE1lido." });
      return;
    }
    const next = readExecutiveReports(req.sessionId).filter((r) => r.id !== req.params.id);
    writeExecutiveReports(req.sessionId, next);
    res.json({ ok: true, reports: next });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao excluir relat\xF3rio."
    });
  }
});
api.use((_req, res) => {
  res.status(404).json({ ok: false, error: "Endpoint da API n\xE3o encontrado." });
});
api.use((err, _req, res, _next) => {
  const status = err && typeof err === "object" && "status" in err && typeof err.status === "number" ? err.status : 500;
  if (status >= 500) {
    console.error("[API Error]", err);
    res.status(status).json({ ok: false, error: "Erro interno no servidor." });
    return;
  }
  const message = err instanceof Error ? err.message : "Requisi\xE7\xE3o inv\xE1lida.";
  res.status(status).json({ ok: false, error: message });
});
app.use("/api", api);
async function startServer() {
  try {
    const migrated = await migrateLegacySessionFiles(persistence.metadata, DATA_ROOT);
    if (migrated.records > 0) {
      console.log(`[persistence] ${migrated.records} registro(s) legado(s) migrado(s) para o MetadataStore.`);
    }
  } catch (err) {
    console.warn("[persistence] Falha ao migrar arquivos legados:", err);
  }
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path14.resolve(__dirname, "dist");
    const precompressed = createPrecompressedStatic(distDir);
    precompressed.warm();
    app.use(precompressed.middleware);
    app.use(
      express.static(distDir, {
        setHeaders: staticCacheHeaders(distDir)
      })
    );
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      if (precompressed.sendIndex(req, res)) return;
      res.sendFile(path14.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`DATA AI AGENT server running on http://0.0.0.0:${PORT}`);
    pythonWorkers.prewarm("db", 1);
    pythonWorkers.prewarm("bi", 1);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
