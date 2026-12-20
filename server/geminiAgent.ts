import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const DEFAULT_ANALYTICS_SCRIPT = path.resolve(process.cwd(), 'python', 'analytics_tools.py');
export const GEMINI_MODEL = 'gemini-helium';
const MAX_TOOL_ITERATIONS = 5;

const GEMINI_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_dataset_metadata',
    description:
      'Consulta metadados reais da base ativa: quantidade de linhas e colunas, nomes das colunas, tipos inferidos, contagem de nulos, valores únicos, amostras e pontuação de qualidade. Sempre chame primeiro quando precisar confirmar quais colunas existem.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'get_descriptive_statistics',
    description:
      'Calcula estatísticas descritivas reais em Pandas (média, mediana, desvio padrão, mínimo, Q1, Q3, máximo, soma, outliers IQR para numéricas e top categorias para texto).',
    parameters: {
      type: 'object',
      properties: {
        columns: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista opcional de nomes de colunas para detalhar.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'aggregate_data',
    description:
      'Executa agrupamento (GROUP BY) e agregação real em Pandas. Ideal para rankings como produto mais vendido, melhor vendedor, faturamento por região, média por categoria, ou totais filtrados.',
    parameters: {
      type: 'object',
      properties: {
        group_by: {
          type: 'string',
          description: 'Coluna categórica ou dimensão pela qual agrupar (ex: produto, vendedor, regiao). Omita apenas para agregação global.',
        },
        metric: {
          type: 'string',
          description: 'Coluna numérica a agregar (ex: receita, quantidade, valor). Omita se agg for "count" de linhas.',
        },
        agg: {
          type: 'string',
          enum: ['sum', 'mean', 'count', 'min', 'max', 'median', 'nunique'],
          description: 'Função de agregação Pandas.',
        },
        sort_order: {
          type: 'string',
          enum: ['desc', 'asc'],
          description: 'Ordenação do resultado (desc para maiores, asc para menores).',
        },
        limit: {
          type: 'number',
          description: 'Quantidade máxima de grupos retornados (1 a 50, padrão 10).',
        },
        filters: {
          type: 'array',
          description: 'Filtros opcionais antes de agregar.',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string' },
              op: { type: 'string', enum: ['eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte', 'is_null', 'not_null'] },
              value: { type: 'string' },
            },
            required: ['column', 'op'],
          },
        },
      },
      required: ['agg'],
    },
  },
  {
    type: 'function' as const,
    name: 'analyze_time_series',
    description:
      'Analisa evolução temporal real em Pandas usando uma coluna de data: faturamento por mês, comparação dos últimos N períodos, pico, menor período, variação percentual e tendência linear (crescimento, queda ou estabilidade).',
    parameters: {
      type: 'object',
      properties: {
        date_column: {
          type: 'string',
          description: 'Nome exato da coluna de data na base.',
        },
        metric_column: {
          type: 'string',
          description: 'Nome da coluna numérica para agregar no tempo (opcional se agg="count").',
        },
        agg: {
          type: 'string',
          enum: ['sum', 'mean', 'count', 'median'],
          description: 'Agregação por período.',
        },
        granularity: {
          type: 'string',
          enum: ['day', 'month', 'quarter', 'year'],
          description: 'Granularidade temporal desejada.',
        },
        last_n_periods: {
          type: 'number',
          description: 'Limita aos últimos N períodos (ex: 6 para últimos seis meses).',
        },
      },
      required: ['date_column'],
    },
  },
  {
    type: 'function' as const,
    name: 'detect_data_quality_issues',
    description:
      'Executa auditoria completa de qualidade em Pandas: valores nulos por coluna, linhas duplicadas, espaços extras, variações de maiúsculas/minúsculas, tipos mistos, datas inválidas e outliers.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'filter_and_preview_rows',
    description:
      'Filtra, ordena e exibe registros reais (até 25 linhas) para inspecionar casos específicos.',
    parameters: {
      type: 'object',
      properties: {
        columns: { type: 'array', items: { type: 'string' } },
        sort_by: { type: 'string' },
        sort_order: { type: 'string', enum: ['asc', 'desc'] },
        limit: { type: 'number' },
        filters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string' },
              op: { type: 'string', enum: ['eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte', 'is_null', 'not_null'] },
              value: { type: 'string' },
            },
            required: ['column', 'op'],
          },
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'compute_correlations',
    description:
      'Calcula a matriz real de correlação de Pearson entre colunas numéricas para identificar relações estatísticas.',
    parameters: {
      type: 'object',
      properties: {
        columns: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista opcional de colunas numéricas.',
        },
      },
    },
  },
];

const ALLOWED_TOOL_NAMES = new Set(GEMINI_TOOLS.map((t) => t.name));

function runPythonTool(
  toolName: string,
  currentCsv: string,
  args: Record<string, unknown>,
  scriptPath: string = DEFAULT_ANALYTICS_SCRIPT
): Promise<Record<string, unknown>> {
  if (!ALLOWED_TOOL_NAMES.has(toolName)) {
    return Promise.resolve({ error: `Ferramenta não autorizada: ${toolName}` });
  }
  return new Promise((resolve) => {
    const child = execFile(
      'python3',
      [scriptPath, '--tool', toolName],
      { timeout: 45_000, maxBuffer: 15 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          let message = 'Falha ao executar análise em Python/Pandas.';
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
          const parsed = JSON.parse(stdout) as { ok: boolean; result?: Record<string, unknown>; error?: string };
          if (!parsed.ok) {
            resolve({ error: parsed.error || 'Erro ao executar ferramenta.' });
            return;
          }
          resolve(parsed.result || {});
        } catch {
          resolve({ error: 'Resposta inválida da ferramenta Python/Pandas.' });
        }
      }
    );
    child.stdin?.write(JSON.stringify({ currentCsv, arguments: args }));
    child.stdin?.end();
  });
}

let cachedClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'A variável de ambiente GEMINI_API_KEY não está configurada no servidor. Verifique o painel Settings > Secrets.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded)\b/i.test(msg);
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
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

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const customStatus = (err as { statusCode?: number })?.statusCode;
  if (customStatus) return { status: customStatus, message: raw };

  if (/API_KEY_INVALID|PERMISSION_DENIED|\b403\b|invalid api key/i.test(raw)) {
    return {
      status: 403,
      message:
        'A chave da API Gemini parece inválida ou sem permissão. Verifique GEMINI_API_KEY em Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(raw)) {
    return {
      status: 429,
      message:
        'Limite de requisições da API Gemini atingido temporariamente. Aguarde alguns instantes e tente novamente.',
    };
  }
  if (/NOT_FOUND|\b404\b/i.test(raw)) {
    return {
      status: 404,
      message: 'Modelo Gemini indisponível no endpoint configurado.',
    };
  }
  if (/timeout|ETIMEDOUT|ECONNRESET|fetch failed/i.test(raw)) {
    return {
      status: 504,
      message: 'Tempo esgotado ao comunicar com a API Gemini. Tente novamente.',
    };
  }
  return {
    status: 502,
    message: `Erro ao processar solicitação no Gemini: ${raw.slice(0, 240)}`,
  };
}

export interface AgentAttachment {
  type: 'chart' | 'table' | 'metrics';
  title?: string;
  chartType?: 'bar' | 'area';
  chartData?: { label: string; primary: number }[];
  seriesLabels?: { primary: string };
  columns?: string[];
  rows?: (string | number)[][];
  metrics?: { label: string; value: string }[];
}

export interface ToolTraceItem {
  tool: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface RunAgentResult {
  reply: string;
  attachments: AgentAttachment[];
  toolTrace: ToolTraceItem[];
  model: string;
  durationMs: number;
}

function summarizeToolResult(toolName: string, result: Record<string, unknown>): string {
  if (result.error) return `Aviso: ${String(result.error)}`;
  if (toolName === 'get_dataset_metadata') {
    return `${result.rowCount ?? 0} linhas, ${result.columnCount ?? 0} colunas, qualidade ${result.qualityScore ?? 0}%`;
  }
  if (toolName === 'aggregate_data') {
    return `Agrupado por ${result.groupBy ?? 'geral'} (${result.agg ?? ''}) · ${result.totalShown ?? 1} resultado(s)`;
  }
  if (toolName === 'analyze_time_series') {
    return `${result.periodsAnalyzed ?? 0} períodos (${result.granularity ?? 'month'}) · tendência de ${result.trendDirection ?? '—'}`;
  }
  if (toolName === 'detect_data_quality_issues') {
    return `Qualidade ${result.qualityScore ?? 0}% · ${result.totalNullCount ?? 0} nulos · ${result.duplicateRowCount ?? 0} duplicadas`;
  }
  if (toolName === 'get_descriptive_statistics') {
    const n = Array.isArray(result.numericStats) ? result.numericStats.length : 0;
    return `Estatísticas de ${n} coluna(s) numérica(s)`;
  }
  if (toolName === 'compute_correlations') {
    const p = Array.isArray(result.topPairs) ? result.topPairs.length : 0;
    return `${p} par(es) de correlação calculados`;
  }
  if (toolName === 'filter_and_preview_rows') {
    return `${result.shownRowCount ?? 0} de ${result.matchedRowCount ?? 0} linhas exibidas`;
  }
  return 'Executado com sucesso';
}

function extractAttachmentsFromToolResult(
  result: Record<string, unknown>,
  attachments: AgentAttachment[]
): void {
  if (result.error) return;
  const chart = result.chart as
    | { title?: string; chartType?: 'bar' | 'area'; primaryLabel?: string; data?: { label: string; primary: number }[] }
    | undefined;
  if (chart && Array.isArray(chart.data) && chart.data.length > 0) {
    // Evita excesso de gráficos duplicados; mantém no máximo 2
    const existingCharts = attachments.filter((a) => a.type === 'chart').length;
    if (existingCharts < 2) {
      attachments.push({
        type: 'chart',
        title: chart.title,
        chartType: chart.chartType || 'bar',
        seriesLabels: { primary: chart.primaryLabel || 'Valor' },
        chartData: chart.data,
      });
    }
  }
  const table = result.table as
    | { title?: string; columns?: string[]; rows?: (string | number)[][] }
    | undefined;
  if (table && Array.isArray(table.columns) && Array.isArray(table.rows) && table.rows.length > 0) {
    const existingTables = attachments.filter((a) => a.type === 'table').length;
    if (existingTables < 2) {
      attachments.push({
        type: 'table',
        title: table.title,
        columns: table.columns,
        rows: table.rows.slice(0, 12),
      });
    }
  }
}

export async function runDataAgent(params: {
  question: string;
  history: ConversationMessage[];
  datasetMeta?: {
    id: string;
    name: string;
    originalFileName: string;
    sizeLabel: string;
    geminiContext: Record<string, unknown>;
  } | null;
  currentCsvPath?: string | null;
  analyticsScriptPath?: string;
}): Promise<RunAgentResult> {
  const start = performance.now();
  const ai = getGeminiClient();

  const hasDataset = Boolean(
    params.datasetMeta && params.currentCsvPath && fs.existsSync(params.currentCsvPath)
  );

  const systemInstruction = hasDataset
    ? [
        'Você é o DATA AI AGENT, um analista de dados sênior que responde sempre em português do Brasil claro, objetivo e profissional.',
        'REGRAS INEGOCIÁVEIS:',
        '1. NUNCA invente números, rankings, datas, tendências, gráficos ou conclusões. Todo número citado DEVE vir dos resultados reais das ferramentas Python/Pandas ou dos metadados abaixo.',
        '2. Sempre que a pergunta exigir cálculos, comparações, rankings, séries temporais, auditoria de qualidade ou correlações, solicite as ferramentas reais (aggregate_data, analyze_time_series, detect_data_quality_issues, get_descriptive_statistics, compute_correlations, filter_and_preview_rows).',
        '3. Antes de responder sobre colunas específicas, verifique se elas realmente existem nos metadados. Se a base NÃO tiver coluna ou dados suficientes para responder (ex.: perguntar sobre vendedor quando não existe coluna de vendedor), informe isso com total transparência e liste as colunas disponíveis.',
        '4. Mantenha o contexto da conversa para perguntas complementares.',
        '5. Estruture a resposta de forma limpa e escaneável: resposta direta primeiro, depois os principais achados com números formatados no padrão brasileiro (ex.: 1.234,56) e, se aplicável, limitações ou próximos passos.',
        '',
        `BASE ATIVA: "${params.datasetMeta!.name}" (${params.datasetMeta!.originalFileName}, ${params.datasetMeta!.sizeLabel})`,
        `METADADOS REAIS:`,
        JSON.stringify(params.datasetMeta!.geminiContext),
      ].join('\n')
    : [
        'Você é o DATA AI AGENT, um analista de dados profissional que responde em português do Brasil.',
        'No momento NÃO há nenhuma base de dados real carregada nesta sessão.',
        'Informe claramente ao usuário que é necessário importar um arquivo CSV, XLSX ou XLS na página "Importar dados" para que você possa realizar análises reais com Python/Pandas. Nunca invente dados ou exemplos simulados como se fossem resultados reais.',
      ].join('\n');

  // Reconstrói histórico recente de forma limpa (sem expor tokens de outros usuários)
  const historyBlocks = params.history.slice(-10).map((msg) => ({
    type: (msg.role === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
    content: [{ type: 'text' as const, text: msg.content }],
  }));

  let runningInput: unknown[] = [
    ...historyBlocks,
    { type: 'user_input', content: [{ type: 'text', text: params.question }] },
  ];

  const attachments: AgentAttachment[] = [];
  const toolTrace: ToolTraceItem[] = [];
  const activeTools = hasDataset ? GEMINI_TOOLS : undefined;

  let finalText = '';

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    const interaction = await callWithRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: runningInput as never,
        system_instruction: systemInstruction,
        tools: activeTools as never,
        store: false,
      })
    );

    const steps = interaction.steps ?? [];
    const functionCalls = steps.filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    if (functionCalls.length === 0 || !hasDataset || !params.currentCsvPath) {
      finalText = interaction.output_text?.trim() || '';
      break;
    }

    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const callArgs =
          call.arguments && typeof call.arguments === 'object'
            ? (call.arguments as Record<string, unknown>)
            : {};
        const output = await runPythonTool(
          call.name,
          params.currentCsvPath!,
          callArgs,
          params.analyticsScriptPath
        );
        toolTrace.push({
          tool: call.name,
          arguments: callArgs,
          ok: !output.error,
          summary: summarizeToolResult(call.name, output),
        });
        extractAttachmentsFromToolResult(output, attachments);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output),
        };
      })
    );

    // Como usamos store: false, reenviamos os steps anteriores + function_result
    // preservando assinaturas de raciocínio e chamadas de ferramenta.
    runningInput = [...runningInput, ...steps, ...resultSteps];

    // Se já estamos na última iteração e veio texto junto, guarda como fallback
    if (interaction.output_text?.trim()) {
      finalText = interaction.output_text.trim();
    }
  }

  if (!finalText) {
    finalText =
      'Consultei os dados disponíveis, mas não obtive uma conclusão textual completa do modelo. Reformule a pergunta de forma mais específica ou tente novamente.';
  }

  return {
    reply: finalText,
    attachments,
    toolTrace,
    model: GEMINI_MODEL,
    durationMs: Math.round(performance.now() - start),
  };
}
