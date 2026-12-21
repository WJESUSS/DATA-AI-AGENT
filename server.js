// server.ts
import "dotenv/config";
import crypto3 from "node:crypto";
import { execFile as execFile3 } from "node:child_process";
import fs4 from "node:fs";
import os from "node:os";
import path3 from "node:path";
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
  "compute_correlations",
  "statistical_suite"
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

// server/dbStore.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path2 from "node:path";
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
function readConnectionsFile(sessionDir) {
  const filePath = path2.join(sessionDir, "db_connections.json");
  if (!fs3.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs3.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeConnectionsFile(sessionDir, list) {
  const filePath = path2.join(sessionDir, "db_connections.json");
  fs3.writeFileSync(filePath, JSON.stringify(list.slice(0, 20), null, 2), "utf-8");
}
function readSqlHistoryFile(sessionDir) {
  const filePath = path2.join(sessionDir, "sql_history.json");
  if (!fs3.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs3.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeSqlHistoryFile(sessionDir, list) {
  const filePath = path2.join(sessionDir, "sql_history.json");
  fs3.writeFileSync(filePath, JSON.stringify(list.slice(0, 50), null, 2), "utf-8");
}

// server/sqlAiHelper.ts
import { GoogleGenAI as GoogleGenAI3 } from "@google/genai";
var SQL_AI_MODEL = "gemini-helium";
var cachedClient3 = null;
function getClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY n\xE3o configurada no servidor. Configure em Settings > Secrets para usar gera\xE7\xE3o e explica\xE7\xE3o de SQL com IA."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient3) {
    cachedClient3 = new GoogleGenAI3({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient3;
}
async function callJson(systemInstruction, prompt, schema) {
  const ai = getClient();
  const interaction = await ai.interactions.create({
    model: SQL_AI_MODEL,
    input: prompt,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Resposta vazia do Gemini.");
  return JSON.parse(text);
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
    }
  );
}

// server/pythonAiHelper.ts
import { GoogleGenAI as GoogleGenAI4 } from "@google/genai";
var PYTHON_AI_MODEL = "gemini-helium";
var cachedClient4 = null;
function getClient2() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY n\xE3o configurada no servidor. Configure em Settings > Secrets para gerar c\xF3digo Python com IA."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient4) {
    cachedClient4 = new GoogleGenAI4({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient4;
}
async function generatePythonAnalysisCode(params) {
  const ai = getClient2();
  const interaction = await ai.interactions.create({
    model: PYTHON_AI_MODEL,
    input: [
      `SOLICITA\xC7\xC3O DO USU\xC1RIO: ${params.prompt}`,
      params.datasetMeta ? `BASE ATIVA (vari\xE1vel 'df' j\xE1 carregada em mem\xF3ria): ${params.datasetMeta.name}
METADADOS REAIS:
${JSON.stringify(params.datasetMeta.geminiContext)}` : "Nenhuma base carregada (df \xE9 um DataFrame vazio)."
    ].join("\n\n"),
    system_instruction: [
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
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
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
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Resposta vazia do Gemini.");
  return JSON.parse(text);
}

// server/biAiHelper.ts
import { GoogleGenAI as GoogleGenAI5 } from "@google/genai";
var BI_AI_MODEL = "gemini-helium";
var cachedClient5 = null;
function getClient3() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY n\xE3o configurada no servidor. Configure em Settings > Secrets para escolher gr\xE1ficos com IA."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient5) {
    cachedClient5 = new GoogleGenAI5({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient5;
}
async function recommendChartWithAi(params) {
  const ai = getClient3();
  const interaction = await ai.interactions.create({
    model: BI_AI_MODEL,
    input: [
      `PERGUNTA DO USU\xC1RIO: ${params.question}`,
      `BASE REAL: ${params.datasetName}`,
      `COLUNAS POR TIPO:
${JSON.stringify(params.schema)}`,
      `METADADOS DA BASE:
${JSON.stringify(params.geminiContext)}`
    ].join("\n\n"),
    system_instruction: [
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
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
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
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Resposta vazia do Gemini.");
  return JSON.parse(text);
}

// server/reportAiHelper.ts
import { GoogleGenAI as GoogleGenAI6 } from "@google/genai";
var REPORT_AI_MODEL = "gemini-helium";
var cachedClient6 = null;
function getClient4() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY n\xE3o configurada no servidor. Configure em Settings > Secrets para redigir conclus\xF5es com IA."
    );
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient6) {
    cachedClient6 = new GoogleGenAI6({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient6;
}
async function generateExecutiveNarrative(params) {
  const ai = getClient4();
  const interaction = await ai.interactions.create({
    model: REPORT_AI_MODEL,
    input: [
      `T\xCDTULO DO RELAT\xD3RIO: ${params.title}`,
      `FOCO / CATEGORIA: ${params.category}`,
      `BASE REAL ANALISADA: ${params.datasetName}`,
      `PERFIL DA BASE:
${JSON.stringify(params.datasetInfo)}`,
      `RESULTADOS REAIS CALCULADOS PELO PYTHON (KPIs, tend\xEAncias, compara\xE7\xF5es, anomalias, rankings):
${JSON.stringify(params.overview)}`,
      params.extraInstructions ? `INSTRU\xC7\xC3O ADICIONAL DO GESTOR: ${params.extraInstructions}` : ""
    ].filter(Boolean).join("\n\n"),
    system_instruction: [
      "Voc\xEA \xE9 um Diretor de Analytics / Consultor Executivo redigindo um relat\xF3rio profissional em portugu\xEAs do Brasil para gestores e diretoria.",
      "RIGOR ABSOLUTO COM DADOS REAIS:",
      "1. Use APENAS os n\xFAmeros, categorias, regi\xF5es, datas e anomalias presentes no JSON fornecido. NUNCA invente n\xFAmeros, percentuais ou causas externas n\xE3o comprovadas.",
      '2. Se a base tiver poucos registros (< 30), valores ausentes relevantes, ou n\xE3o possuir coluna temporal/regi\xE3o, classifique confidenceLevel como "limitada" (ou "moderada") e explique explicitamente em dataLimitations.',
      '3. NUNCA apresente recomenda\xE7\xF5es como certezas quando os dados n\xE3o forem suficientes: use linguagem prudente ("os dados sugerem", "recomenda-se validar", "h\xE1 ind\xEDcio preliminar").',
      "4. Escreva textos claros, objetivos, executivos e sem jarg\xF5es t\xE9cnicos desnecess\xE1rios.",
      "5. Em keyFindings, liste 3 a 5 descobertas concretas com os n\xFAmeros reais. Em recommendations, liste 2 a 4 pr\xF3ximos passos pr\xE1ticos condicionados \xE0 sufici\xEAncia dos dados."
    ].join("\n"),
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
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
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Resposta vazia do Gemini.");
  return JSON.parse(text);
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path3.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var IS_PROD = process.env.NODE_ENV === "production";
var SESSION_COOKIE = "data_ai_sid";
var SESSION_SECRET = process.env.SESSION_SECRET || crypto3.randomBytes(32).toString("hex");
var DB_VAULT_SECRET = process.env.DB_ENCRYPTION_KEY || SESSION_SECRET;
var DATA_ROOT = path3.resolve(__dirname, "data", "sessions");
var PYTHON_SCRIPT = path3.resolve(__dirname, "python", "data_processor.py");
var ANALYTICS_TOOLS_SCRIPT = path3.resolve(__dirname, "python", "analytics_tools.py");
var SQL_ENGINE_SCRIPT = path3.resolve(__dirname, "python", "sql_engine.py");
var DB_ENGINE_SCRIPT = path3.resolve(__dirname, "python", "db_engine.py");
var PYTHON_SANDBOX_SCRIPT = path3.resolve(__dirname, "python", "python_sandbox.py");
var BI_ENGINE_SCRIPT = path3.resolve(__dirname, "python", "bi_engine.py");
var REPORT_EXPORTER_SCRIPT = path3.resolve(__dirname, "python", "report_exporter.py");
var ALLOWED_EXTS = /* @__PURE__ */ new Set([".csv", ".xlsx", ".xls"]);
var MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
var SAFE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
var CHAT_RATE_LIMIT_PER_MIN = 20;
var CHAT_MIN_INTERVAL_MS = 1e3;
var chatRateBuckets = /* @__PURE__ */ new Map();
var chatActiveRequests = /* @__PURE__ */ new Set();
fs4.mkdirSync(DATA_ROOT, { recursive: true });
function signSessionId(sid) {
  const sig = crypto3.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  return `${sid}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!SAFE_ID_RE.test(sid)) return null;
  const expected = crypto3.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto3.timingSafeEqual(a, b)) return null;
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
  const newSid = `sess_${crypto3.randomBytes(16).toString("hex")}`;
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
  const dir = path3.resolve(DATA_ROOT, sessionId);
  if (!dir.startsWith(DATA_ROOT + path3.sep)) {
    throw new Error("Acesso negado ao diret\xF3rio da sess\xE3o.");
  }
  fs4.mkdirSync(dir, { recursive: true });
  return dir;
}
function resolveDatasetDir(sessionId, datasetId) {
  if (!SAFE_ID_RE.test(datasetId)) {
    throw new Error("Identificador de base inv\xE1lido.");
  }
  const sessionDir = resolveSessionDir(sessionId);
  const dir = path3.resolve(sessionDir, datasetId);
  if (!dir.startsWith(sessionDir + path3.sep)) {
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
  const withoutExt = path3.basename(originalName, path3.extname(originalName));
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
  const metaPath = path3.join(datasetDir, "metadata.json");
  if (!fs4.existsSync(metaPath)) return null;
  try {
    return JSON.parse(fs4.readFileSync(metaPath, "utf-8"));
  } catch {
    return null;
  }
}
function writeDatasetMeta(datasetDir, meta) {
  fs4.writeFileSync(path3.join(datasetDir, "metadata.json"), JSON.stringify(meta, null, 2), "utf-8");
}
var app = express();
app.set("trust proxy", 1);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: "5mb" }));
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path3.extname(file.originalname || "").toLowerCase();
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
    const entries = fs4.readdirSync(sessionDir, { withFileTypes: true });
    const list = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const meta = readDatasetMeta(path3.join(sessionDir, entry.name));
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
    const ext = path3.extname(originalName).toLowerCase();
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
    const datasetId = `ds_${crypto3.randomBytes(10).toString("hex")}`;
    let datasetDir = "";
    try {
      datasetDir = resolveDatasetDir(req.sessionId, datasetId);
      fs4.mkdirSync(datasetDir, { recursive: true });
      const rawPath = path3.join(datasetDir, `upload${ext}`);
      const originalCsv = path3.join(datasetDir, "original.csv");
      const currentCsv = path3.join(datasetDir, "current.csv");
      fs4.writeFileSync(rawPath, req.file.buffer);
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
        originalFileName: path3.basename(originalName).slice(0, 180),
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
      if (datasetDir && fs4.existsSync(datasetDir)) {
        fs4.rmSync(datasetDir, { recursive: true, force: true });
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
    const rawPath = path3.join(dir, `upload.${meta.sourceType}`);
    const pyResult = await runPythonProcessor("ingest", {
      rawPath,
      ext: `.${meta.sourceType}`,
      originalCsv: path3.join(dir, "original.csv"),
      currentCsv: path3.join(dir, "current.csv"),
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
      currentCsv: path3.join(dir, "current.csv"),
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
      currentCsv: path3.join(dir, "current.csv"),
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
        id: `tr_${crypto3.randomBytes(6).toString("hex")}`,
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
      originalCsv: path3.join(dir, "original.csv"),
      currentCsv: path3.join(dir, "current.csv")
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
    const currentCsv = path3.join(dir, "current.csv");
    if (!fs4.existsSync(currentCsv)) {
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
    fs4.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  } catch {
    res.status(400).json({ ok: false, error: "Falha ao remover base." });
  }
});
function getChatsFilePath(sessionId) {
  const sessionDir = resolveSessionDir(sessionId);
  return path3.join(sessionDir, "chats.json");
}
function readSessionChats(sessionId) {
  const filePath = getChatsFilePath(sessionId);
  if (!fs4.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs4.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeSessionChats(sessionId, sessions) {
  const filePath = getChatsFilePath(sessionId);
  fs4.writeFileSync(filePath, JSON.stringify(sessions.slice(0, 30), null, 2), "utf-8");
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
      id: `chat_${crypto3.randomBytes(8).toString("hex")}`,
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
        currentCsvPath = path3.join(dir, "current.csv");
      }
    }
    const sessions = readSessionChats(sessionId);
    let session = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : void 0;
    if (!session) {
      session = {
        id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto3.randomBytes(8).toString("hex")}`,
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
      id: `msg_${crypto3.randomBytes(6).toString("hex")}`,
      role: "user",
      content: message,
      timestamp: now,
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name
    };
    const assistantMessage = {
      id: `msg_${crypto3.randomBytes(6).toString("hex")}`,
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
  return path3.join(sessionDir, "traces.json");
}
function readSessionTraces(sessionId) {
  const filePath = getTracesFilePath(sessionId);
  if (!fs4.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs4.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeSessionTraces(sessionId, traces) {
  const filePath = getTracesFilePath(sessionId);
  fs4.writeFileSync(filePath, JSON.stringify(traces.slice(0, 40), null, 2), "utf-8");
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
    currentCsvPath: path3.join(dir, "current.csv")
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
          id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto3.randomBytes(8).toString("hex")}`,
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
        id: `msg_${crypto3.randomBytes(6).toString("hex")}`,
        role: "user",
        content: question,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name
      };
      const assistantMessage = {
        id: `msg_${crypto3.randomBytes(6).toString("hex")}`,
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
function runDbEngine(payload, timeoutMs = 25e3) {
  return new Promise((resolve, reject) => {
    const child = execFile3(
      "python3",
      [DB_ENGINE_SCRIPT],
      { timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = "Falha ao executar opera\xE7\xE3o SQLAlchemy.";
          let extra = {};
          if (stderr) {
            try {
              const parsed = JSON.parse(stderr.trim());
              if (parsed?.error) message = String(parsed.error);
              extra = parsed;
            } catch {
              message = stderr.trim().slice(0, 350) || message;
            }
          }
          const e = new Error(message);
          if (extra.validation) e.validation = extra.validation;
          reject(e);
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          if (!parsed.ok) {
            reject(new Error(parsed.error || "Erro retornado pelo motor SQLAlchemy."));
            return;
          }
          resolve(parsed);
        } catch {
          reject(new Error("Resposta inv\xE1lida do motor SQLAlchemy."));
        }
      }
    );
    child.stdin?.write(JSON.stringify(payload));
    child.stdin?.end();
  });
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
function safeTableIdentifier(name) {
  const cleaned = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
  if (!cleaned) return "dados";
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}
function buildSessionDatasetCsvMap(sessionId, singleDatasetId) {
  const sessionDir = resolveSessionDir(sessionId);
  const entries = fs4.readdirSync(sessionDir, { withFileTypes: true });
  const csvMap = {};
  const labelMap = {};
  const usedNames = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    if (singleDatasetId && entry.name !== singleDatasetId) continue;
    const dir = path3.join(sessionDir, entry.name);
    const csvPath = path3.join(dir, "current.csv");
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== sessionId || !fs4.existsSync(csvPath)) continue;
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
function buildConnectionPayload(conn) {
  const creds = decryptCredentials(conn.encryptedCredentials, DB_VAULT_SECRET);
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
api.post("/db/connections", async (req, res) => {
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
    const permissions = sanitizeDbPermissions(req.body?.permissions);
    const allowedTables = Array.isArray(req.body?.allowedTables) ? req.body.allowedTables.filter((t) => typeof t === "string" && t.trim().length > 0).slice(0, 200) : [];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `dbc_${crypto3.randomBytes(8).toString("hex")}`,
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
api.patch("/db/connections/:id/permissions", (req, res) => {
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
      id: `sql_${crypto3.randomBytes(6).toString("hex")}`,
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
      id: `sql_${crypto3.randomBytes(6).toString("hex")}`,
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
function getPythonHistoryPath(sessionId) {
  return path3.join(resolveSessionDir(sessionId), "python_history.json");
}
function readPythonHistory(sessionId) {
  const filePath = getPythonHistoryPath(sessionId);
  if (!fs4.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs4.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writePythonHistory(sessionId, list) {
  fs4.writeFileSync(getPythonHistoryPath(sessionId), JSON.stringify(list.slice(0, 40), null, 2), "utf-8");
}
function runPythonSandboxSubprocess(payload, timeoutMs = 15e3) {
  return new Promise((resolve, reject) => {
    const child = execFile3(
      "python3",
      [PYTHON_SANDBOX_SCRIPT],
      {
        timeout: timeoutMs,
        maxBuffer: 15 * 1024 * 1024,
        // Ambiente mínimo sem segredos (sem GEMINI_API_KEY, SESSION_SECRET, etc.)
        env: {
          PATH: process.env.PATH || "/usr/bin:/bin",
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONNOUSERSITE: "1",
          OPENBLAS_NUM_THREADS: "1",
          OMP_NUM_THREADS: "1",
          MKL_NUM_THREADS: "1",
          NUMEXPR_NUM_THREADS: "1",
          LC_ALL: "C.UTF-8",
          LANG: "C.UTF-8"
        }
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
    child.stdin?.write(JSON.stringify(payload));
    child.stdin?.end();
  });
}
api.post("/python/validate", async (req, res) => {
  try {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const out = await runPythonSandboxSubprocess({ action: "validate", code }, 8e3);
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
        currentCsv = path3.join(dir, "current.csv");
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
      (timeoutSec + 3) * 1e3
    );
    const runRecord = {
      id: `py_${crypto3.randomBytes(6).toString("hex")}`,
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
function runBiEngine(action, payload) {
  return new Promise((resolve, reject) => {
    const child = execFile3(
      "python3",
      [BI_ENGINE_SCRIPT, "--action", action],
      { timeout: 3e4, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = "Falha ao calcular visualiza\xE7\xF5es com Python/Pandas.";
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
          if (!parsed.ok || !parsed.result) {
            reject(new Error(parsed.error || "Erro retornado pelo motor de BI."));
            return;
          }
          resolve(parsed.result);
        } catch {
          reject(new Error("Resposta inv\xE1lida do motor de BI Python."));
        }
      }
    );
    child.stdin?.write(JSON.stringify(payload));
    child.stdin?.end();
  });
}
function getBiDashboardsPath(sessionId) {
  return path3.join(resolveSessionDir(sessionId), "bi_dashboards.json");
}
function readBiDashboards(sessionId) {
  const file = getBiDashboardsPath(sessionId);
  if (!fs4.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs4.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeBiDashboards(sessionId, list) {
  fs4.writeFileSync(getBiDashboardsPath(sessionId), JSON.stringify(list.slice(0, 30), null, 2), "utf-8");
}
function resolveCurrentCsvForBi(sessionId, datasetId) {
  if (!datasetId || !SAFE_ID_RE.test(datasetId)) {
    throw new Error("Selecione uma base de dados importada v\xE1lida.");
  }
  const dir = resolveDatasetDir(sessionId, datasetId);
  const currentCsv = path3.join(dir, "current.csv");
  const meta = readDatasetMeta(dir);
  if (!meta || meta.sessionId !== sessionId || !fs4.existsSync(currentCsv)) {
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
      id: typeof w.id === "string" && SAFE_ID_RE.test(w.id) ? w.id : `wdg_${crypto3.randomBytes(6).toString("hex")}`,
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
      id: existingId || `bid_${crypto3.randomBytes(6).toString("hex")}`,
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
function getReportsPath(sessionId) {
  return path3.join(resolveSessionDir(sessionId), "executive_reports.json");
}
function readExecutiveReports(sessionId) {
  const file = getReportsPath(sessionId);
  if (!fs4.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs4.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeExecutiveReports(sessionId, list) {
  fs4.writeFileSync(getReportsPath(sessionId), JSON.stringify(list.slice(0, 40), null, 2), "utf-8");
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
function runReportExporter(format, reportPayload, outputPath) {
  return new Promise((resolve, reject) => {
    const child = execFile3(
      "python3",
      [REPORT_EXPORTER_SCRIPT, "--format", format, "--output", outputPath],
      { timeout: 35e3, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = `Falha ao exportar relat\xF3rio em ${format.toUpperCase()}.`;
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
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("Resposta inv\xE1lida do exportador de relat\xF3rios."));
        }
      }
    );
    child.stdin?.write(JSON.stringify(reportPayload));
    child.stdin?.end();
  });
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
    const currentCsv = path3.join(dir, "current.csv");
    if (!meta || meta.sessionId !== sessionId || !fs4.existsSync(currentCsv)) {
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
      id: `rep_${crypto3.randomBytes(6).toString("hex")}`,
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
  const tmpDir = fs4.mkdtempSync(path3.join(os.tmpdir(), "dataai_rep_"));
  const ext = format === "xlsx" ? "xlsx" : "pdf";
  const outPath = path3.join(tmpDir, `relatorio.${ext}`);
  const safeFileName = String(report.title || "relatorio").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "relatorio";
  try {
    await runReportExporter(format, report, outPath);
    const contentType = format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}.${ext}"`);
    res.send(fs4.readFileSync(outPath));
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao exportar relat\xF3rio."
    });
  } finally {
    fs4.rmSync(tmpDir, { recursive: true, force: true });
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
  const message = err instanceof Error ? err.message : "Erro interno no servidor.";
  const status = err && typeof err === "object" && "status" in err && typeof err.status === "number" ? err.status : 500;
  res.status(status).json({ ok: false, error: message });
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
    const distDir = path3.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path3.join(distDir, "index.html"));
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
