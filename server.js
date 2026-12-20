// server.ts
import "dotenv/config";
import crypto2 from "node:crypto";
import { execFile as execFile3 } from "node:child_process";
import fs3 from "node:fs";
import path2 from "node:path";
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
          items: {
            type: "object",
            properties: {
              column: { type: "string" },
              op: { type: "string", enum: ["eq", "neq", "contains", "gt", "gte", "lt", "lte", "is_null", "not_null"] },
              value: { type: "string" }
            },
            required: ["column", "op"]
          }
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
          items: {
            type: "object",
            properties: {
              column: { type: "string" },
              op: { type: "string", enum: ["eq", "neq", "contains", "gt", "gte", "lt", "lte", "is_null", "not_null"] },
              value: { type: "string" }
            },
            required: ["column", "op"]
          }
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
import fs2 from "node:fs";
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
var ORCHESTRATOR_MODEL = "gemini-helium";
var MAX_SQL_ATTEMPTS = 2;
var MAX_ORCHESTRATOR_RETRIES = 1;
var ALLOWED_PYTHON_TOOLS = /* @__PURE__ */ new Set([
  "get_dataset_metadata",
  "get_descriptive_statistics",
  "aggregate_data",
  "analyze_time_series",
  "detect_data_quality_issues",
  "filter_and_preview_rows",
  "compute_correlations"
]);
var cachedClient2 = null;
function getGeminiClient2() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "A vari\xE1vel de ambiente GEMINI_API_KEY n\xE3o est\xE1 configurada no servidor. Verifique Settings > Secrets."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient2) {
    cachedClient2 = new GoogleGenAI2({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient2;
}
function isRetryable(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded)\b/i.test(msg);
}
async function callJsonGemini(params) {
  const ai = getGeminiClient2();
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: ORCHESTRATOR_MODEL,
        input: params.prompt,
        system_instruction: params.systemInstruction,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: params.schema
        }
      });
      const text = interaction.output_text?.trim();
      if (!text) throw new Error("Resposta JSON vazia do modelo Gemini.");
      return JSON.parse(text);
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
      { timeout: timeoutMs, maxBuffer: 15 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = "Falha ao executar processo Python.";
          if (stderr) {
            try {
              const parsed = JSON.parse(stderr.trim());
              if (parsed?.error) message = String(parsed.error);
            } catch {
              message = stderr.trim().slice(0, 300) || message;
            }
          }
          resolve({ ok: false, error: message });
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
        let chartType = plan.preferredChartType || pyChart.chartType || "bar";
        if (chartType === "pie" && cleanData.length > 6) chartType = "bar";
        return {
          title: pyChart.title || plan.vizGoal || "Visualiza\xE7\xE3o dos dados",
          chartType,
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
        let chartType = plan.preferredChartType || "bar";
        if (chartType === "pie" && data.length > 6) chartType = "bar";
        return {
          title: plan.vizGoal || `${sqlResult.columns[numIdx]} por ${sqlResult.columns[labelIdx]}`,
          chartType,
          primaryLabel: sqlResult.columns[numIdx],
          data
        };
      }
    }
  }
  return void 0;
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
  const hasDataset = Boolean(
    params.datasetMeta && params.currentCsvPath && fs2.existsSync(params.currentCsvPath)
  );
  log("orchestrator", "info", `Pergunta recebida: "${params.question.slice(0, 120)}"`);
  if (!hasDataset) {
    log("orchestrator", "warn", "Nenhuma base real carregada na sess\xE3o. Solicitando importa\xE7\xE3o antes de executar agentes.");
    const noDataMsg = "N\xE3o h\xE1 nenhuma base de dados real carregada nesta sess\xE3o. Importe um arquivo CSV, XLSX ou XLS na p\xE1gina **Importar dados** para que o Orquestrador possa acionar os agentes SQL, Python, Visualiza\xE7\xE3o e Analista sobre seus registros reais.";
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "orchestrator",
      agentName: "Agente Orquestrador",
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
  try {
    plan = await callJsonGemini({
      systemInstruction: [
        "Voc\xEA \xE9 o AGENTE ORQUESTRADOR de uma plataforma profissional de an\xE1lise de dados.",
        'Analise a pergunta do usu\xE1rio em portugu\xEAs, os metadados reais da tabela "dados" e o hist\xF3rico recente.',
        "Defina um plano enxuto e real indicando quais agentes especializados acionar:",
        "- Agente SQL (requiresSql): \xF3timo para filtrar, listar, conferir totais exatos, agrupamentos e rankings tabulares.",
        "- Agente Python (requiresPython): escolha EXATAMENTE UMA ferramenta entre:",
        "  get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations.",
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
    const rawArgsStr = plan.pythonArgsJson;
    if (rawArgsStr && typeof rawArgsStr === "string") {
      try {
        plan.pythonArgs = JSON.parse(rawArgsStr);
      } catch {
        plan.pythonArgs = {};
      }
    } else {
      plan.pythonArgs = {};
    }
    if (plan.requiresPython && (!plan.pythonTool || !ALLOWED_PYTHON_TOOLS.has(plan.pythonTool))) {
      plan.pythonTool = "get_descriptive_statistics";
    }
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "orchestrator",
      agentName: "Agente Orquestrador",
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
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "orchestrator",
      agentName: "Agente Orquestrador",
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
      const sqlGen = await callJsonGemini({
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
      });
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
        steps.push({
          id: `st_${crypto.randomBytes(4).toString("hex")}`,
          agent: "sql_agent",
          agentName: "Agente SQL",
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
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "sql_agent",
      agentName: "Agente SQL",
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
      steps.push({
        id: `st_${crypto.randomBytes(4).toString("hex")}`,
        agent: "python_agent",
        agentName: "Agente Python",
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
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "python_agent",
      agentName: "Agente Python",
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
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "sql_agent",
      agentName: "Agente SQL",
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
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "python_agent",
      agentName: "Agente Python",
      title: "An\xE1lise estat\xEDstica Python",
      status: "skipped",
      durationMs: 0,
      toolsUsed: [],
      summary: "Dispensado pelo Orquestrador para esta solicita\xE7\xE3o."
    });
  }
  for (let round = 0; round <= MAX_ORCHESTRATOR_RETRIES; round++) {
    const vizStart = performance.now();
    if (plan.requiresVisualization) {
      chart = buildChartFromRealOutputs(plan, sqlResult, pythonResult);
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (chart) {
        log("viz_agent", "success", `Gr\xE1fico "${chart.chartType}" gerado com ${chart.data.length} ponto(s) reais.`);
        steps.push({
          id: `st_${crypto.randomBytes(4).toString("hex")}`,
          agent: "viz_agent",
          agentName: "Agente Visualiza\xE7\xE3o",
          title: round > 0 ? "Atualiza\xE7\xE3o do gr\xE1fico" : "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: round > 0 ? "retried" : "completed",
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: ["chart_spec_builder"],
          summary: `Gr\xE1fico ${chart.chartType} (${chart.data.length} pontos reais)`,
          outputPreview: { title: chart.title, chartType: chart.chartType, points: chart.data.length }
        });
      } else {
        log("viz_agent", "warn", "N\xE3o houve s\xE9rie num\xE9rica tabular suficiente para gerar gr\xE1fico.");
        steps.push({
          id: `st_${crypto.randomBytes(4).toString("hex")}`,
          agent: "viz_agent",
          agentName: "Agente Visualiza\xE7\xE3o",
          title: "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: "skipped",
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: [],
          summary: "Dados insuficientes para plotagem autom\xE1tica."
        });
      }
    } else {
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (round === 0) {
        steps.push({
          id: `st_${crypto.randomBytes(4).toString("hex")}`,
          agent: "viz_agent",
          agentName: "Agente Visualiza\xE7\xE3o",
          title: "Gera\xE7\xE3o de visualiza\xE7\xE3o",
          status: "skipped",
          durationMs: 0,
          toolsUsed: [],
          summary: "N\xE3o solicitado pelo plano do Orquestrador."
        });
      }
    }
    const analystStart = performance.now();
    analyst = await callJsonGemini({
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
        `RODADA DE VERIFICA\xC7\xC3O: ${round + 1} de ${MAX_ORCHESTRATOR_RETRIES + 1}`,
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
    });
    const willRetry = round < MAX_ORCHESTRATOR_RETRIES && analyst.needsRetry && (analyst.retryTarget === "sql" || analyst.retryTarget === "python");
    steps.push({
      id: `st_${crypto.randomBytes(4).toString("hex")}`,
      agent: "analyst_agent",
      agentName: "Agente Analista",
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
          const replan = await callJsonGemini({
            systemInstruction: [
              "Voc\xEA \xE9 o AGENTE ORQUESTRADOR ajustando uma chamada Python/Pandas ap\xF3s revis\xE3o do Agente Analista.",
              "Escolha EXATAMENTE UMA ferramenta entre: get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations.",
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
          });
          if (ALLOWED_PYTHON_TOOLS.has(replan.tool)) {
            nextTool = replan.tool;
          }
          try {
            nextArgs = JSON.parse(replan.argsJson || "{}");
          } catch {
            nextArgs = {};
          }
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
  return {
    id: traceId,
    question: params.question,
    datasetId: dsMeta.id,
    datasetName: dsMeta.name,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    status,
    retryCount,
    totalDurationMs,
    model: ORCHESTRATOR_MODEL,
    plan,
    steps,
    logs,
    sqlResult,
    pythonResult,
    chart,
    table,
    metrics: analyst?.metrics?.slice(0, 4) || [],
    analyst,
    finalAnswer: analyst?.finalAnswer || "N\xE3o foi poss\xEDvel concluir a s\xEDntese dos resultados."
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var IS_PROD = process.env.NODE_ENV === "production";
var SESSION_COOKIE = "data_ai_sid";
var SESSION_SECRET = process.env.SESSION_SECRET || crypto2.randomBytes(32).toString("hex");
var DATA_ROOT = path2.resolve(__dirname, "data", "sessions");
var PYTHON_SCRIPT = path2.resolve(__dirname, "python", "data_processor.py");
var ANALYTICS_TOOLS_SCRIPT = path2.resolve(__dirname, "python", "analytics_tools.py");
var SQL_ENGINE_SCRIPT = path2.resolve(__dirname, "python", "sql_engine.py");
var ALLOWED_EXTS = /* @__PURE__ */ new Set([".csv", ".xlsx", ".xls"]);
var MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
var SAFE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
var CHAT_RATE_LIMIT_PER_MIN = 20;
var CHAT_MIN_INTERVAL_MS = 1e3;
var chatRateBuckets = /* @__PURE__ */ new Map();
var chatActiveRequests = /* @__PURE__ */ new Set();
fs3.mkdirSync(DATA_ROOT, { recursive: true });
function signSessionId(sid) {
  const sig = crypto2.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  return `${sid}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!SAFE_ID_RE.test(sid)) return null;
  const expected = crypto2.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto2.timingSafeEqual(a, b)) return null;
  return sid;
}
function setSessionCookie(res, sid) {
  const value = signSessionId(sid);
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${60 * 60 * 24 * 30}`
  );
}
function getOrCreateSession(req, res, next) {
  const existing = verifySessionToken(req.cookies?.[SESSION_COOKIE]);
  if (existing) {
    req.sessionId = existing;
    next();
    return;
  }
  const newSid = `sess_${crypto2.randomBytes(16).toString("hex")}`;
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
  const xrw = req.headers["x-requested-with"];
  if (xrw === "XMLHttpRequest") {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(",")[0].trim()) {
        next();
        return;
      }
    } catch {
    }
  }
  res.status(403).json({ ok: false, error: "Origem da requisi\xE7\xE3o n\xE3o autorizada." });
}
function resolveSessionDir(sessionId) {
  if (!SAFE_ID_RE.test(sessionId)) {
    throw new Error("Sess\xE3o inv\xE1lida.");
  }
  const dir = path2.resolve(DATA_ROOT, sessionId);
  if (!dir.startsWith(DATA_ROOT + path2.sep)) {
    throw new Error("Acesso negado ao diret\xF3rio da sess\xE3o.");
  }
  fs3.mkdirSync(dir, { recursive: true });
  return dir;
}
function resolveDatasetDir(sessionId, datasetId) {
  if (!SAFE_ID_RE.test(datasetId)) {
    throw new Error("Identificador de base inv\xE1lido.");
  }
  const sessionDir = resolveSessionDir(sessionId);
  const dir = path2.resolve(sessionDir, datasetId);
  if (!dir.startsWith(sessionDir + path2.sep)) {
    throw new Error("Acesso negado \xE0 base de dados.");
  }
  return dir;
}
function runPythonProcessor(action, payload) {
  return new Promise((resolve, reject) => {
    const child = execFile3(
      "python3",
      [PYTHON_SCRIPT, "--action", action],
      { timeout: 6e4, maxBuffer: 25 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = "Falha ao processar arquivo com Python/Pandas.";
          if (stderr) {
            try {
              const parsed = JSON.parse(stderr.trim());
              if (parsed?.error) message = String(parsed.error);
            } catch {
              message = stderr.trim().slice(0, 300) || message;
            }
          }
          reject(new Error(message));
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          if (!parsed.ok) {
            reject(new Error(parsed.error || "Erro retornado pelo motor Pandas."));
            return;
          }
          resolve(parsed);
        } catch {
          reject(new Error("Resposta inv\xE1lida do motor Python/Pandas."));
        }
      }
    );
    child.stdin?.write(JSON.stringify(payload));
    child.stdin?.end();
  });
}
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}
function safeBaseName(originalName) {
  const withoutExt = path2.basename(originalName, path2.extname(originalName));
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
  const metaPath = path2.join(datasetDir, "metadata.json");
  if (!fs3.existsSync(metaPath)) return null;
  try {
    return JSON.parse(fs3.readFileSync(metaPath, "utf-8"));
  } catch {
    return null;
  }
}
function writeDatasetMeta(datasetDir, meta) {
  fs3.writeFileSync(path2.join(datasetDir, "metadata.json"), JSON.stringify(meta, null, 2), "utf-8");
}
var app = express();
app.set("trust proxy", 1);
app.use(cookieParser());
app.use(express.json({ limit: "5mb" }));
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path2.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error("Formato inv\xE1lido. Envie apenas arquivos CSV, XLSX ou XLS."));
      return;
    }
    cb(null, true);
  }
});
var api = express.Router();
api.use(getOrCreateSession);
api.use(requireCsrfCheck);
api.get("/health", (_req, res) => {
  res.json({ ok: true, engine: "python3-pandas", formats: ["csv", "xlsx", "xls"] });
});
api.get("/datasets", (req, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId);
    const entries = fs3.readdirSync(sessionDir, { withFileTypes: true });
    const list = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const meta = readDatasetMeta(path2.join(sessionDir, entry.name));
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
    const ext = path2.extname(originalName).toLowerCase();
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
    const datasetId = `ds_${crypto2.randomBytes(10).toString("hex")}`;
    let datasetDir = "";
    try {
      datasetDir = resolveDatasetDir(req.sessionId, datasetId);
      fs3.mkdirSync(datasetDir, { recursive: true });
      const rawPath = path2.join(datasetDir, `upload${ext}`);
      const originalCsv = path2.join(datasetDir, "original.csv");
      const currentCsv = path2.join(datasetDir, "current.csv");
      fs3.writeFileSync(rawPath, req.file.buffer);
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
        originalFileName: path2.basename(originalName).slice(0, 180),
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
      if (datasetDir && fs3.existsSync(datasetDir)) {
        fs3.rmSync(datasetDir, { recursive: true, force: true });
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
    const rawPath = path2.join(dir, `upload.${meta.sourceType}`);
    const pyResult = await runPythonProcessor("ingest", {
      rawPath,
      ext: `.${meta.sourceType}`,
      originalCsv: path2.join(dir, "original.csv"),
      currentCsv: path2.join(dir, "current.csv"),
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
      currentCsv: path2.join(dir, "current.csv"),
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
      currentCsv: path2.join(dir, "current.csv"),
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
        id: `tr_${crypto2.randomBytes(6).toString("hex")}`,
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
      originalCsv: path2.join(dir, "original.csv"),
      currentCsv: path2.join(dir, "current.csv")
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
    const currentCsv = path2.join(dir, "current.csv");
    if (!fs3.existsSync(currentCsv)) {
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
    fs3.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  } catch {
    res.status(400).json({ ok: false, error: "Falha ao remover base." });
  }
});
function getChatsFilePath(sessionId) {
  const sessionDir = resolveSessionDir(sessionId);
  return path2.join(sessionDir, "chats.json");
}
function readSessionChats(sessionId) {
  const filePath = getChatsFilePath(sessionId);
  if (!fs3.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs3.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeSessionChats(sessionId, sessions) {
  const filePath = getChatsFilePath(sessionId);
  fs3.writeFileSync(filePath, JSON.stringify(sessions.slice(0, 30), null, 2), "utf-8");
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
      id: `chat_${crypto2.randomBytes(8).toString("hex")}`,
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
        currentCsvPath = path2.join(dir, "current.csv");
      }
    }
    const sessions = readSessionChats(sessionId);
    let session = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : void 0;
    if (!session) {
      session = {
        id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto2.randomBytes(8).toString("hex")}`,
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
      id: `msg_${crypto2.randomBytes(6).toString("hex")}`,
      role: "user",
      content: message,
      timestamp: now,
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name
    };
    const assistantMessage = {
      id: `msg_${crypto2.randomBytes(6).toString("hex")}`,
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
function getTracesFilePath(sessionId) {
  const sessionDir = resolveSessionDir(sessionId);
  return path2.join(sessionDir, "traces.json");
}
function readSessionTraces(sessionId) {
  const filePath = getTracesFilePath(sessionId);
  if (!fs3.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs3.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeSessionTraces(sessionId, traces) {
  const filePath = getTracesFilePath(sessionId);
  fs3.writeFileSync(filePath, JSON.stringify(traces.slice(0, 40), null, 2), "utf-8");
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
    currentCsvPath: path2.join(dir, "current.csv")
  };
}
api.get("/agents/status", (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: ORCHESTRATOR_MODEL,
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
    const trace = await executeMultiAgentAnalysis({
      question,
      history: historyForAgent,
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance
    });
    const traces = readSessionTraces(sessionId);
    writeSessionTraces(sessionId, [trace, ...traces.filter((t) => t.id !== trace.id)]);
    if (syncChat) {
      if (!chatSession) {
        chatSession = {
          id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto2.randomBytes(8).toString("hex")}`,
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
        id: `msg_${crypto2.randomBytes(6).toString("hex")}`,
        role: "user",
        content: question,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name
      };
      const assistantMessage = {
        id: `msg_${crypto2.randomBytes(6).toString("hex")}`,
        role: "assistant",
        content: trace.finalAnswer,
        timestamp: trace.createdAt,
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name,
        attachments: traceToAttachments(trace),
        toolTrace,
        traceId: trace.id,
        agentsUsed,
        model: trace.model,
        durationMs: trace.totalDurationMs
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
    const trace = await executeMultiAgentAnalysis({
      question: original.question,
      history: [],
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance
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
app.use("/api", api);
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`DATA AI AGENT server running on http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
