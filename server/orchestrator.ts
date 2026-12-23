import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { generateJsonWithAI } from './ai/service/aiService.ts';
import { computeConfidenceSeal } from './semantic/confidenceSeal.ts';
import { AIProviderId, AITaskCategory, AITaskType } from './ai/schemas/providerConfig.ts';
import { getSanitizedPythonEnv, parsePythonStderr } from './pythonEnv.ts';
import type {
  AgentLogEntry,
  AgentRoleId,
  AgentStepRecord,
  AnalysisTrace,
  AnalystVerification,
  ChartSpec,
  ExecutionPlan,
  MetricCard,
  PythonAgentOutput,
  SqlAgentOutput,
  StepStatus,
  TableSpec,
} from '../src/types/platform.ts';

export type {
  AgentLogEntry,
  AgentRoleId,
  AgentStepRecord,
  AnalysisTrace,
  AnalystVerification,
  ChartSpec,
  ExecutionPlan,
  MetricCard,
  PythonAgentOutput,
  SqlAgentOutput,
  StepStatus,
  TableSpec,
};

export const ORCHESTRATOR_MODEL = 'multi-ia';
const MAX_SQL_ATTEMPTS = 2;
const MAX_ORCHESTRATOR_RETRIES = 1;

const ALLOWED_PYTHON_TOOLS = new Set([
  'get_dataset_metadata',
  'get_descriptive_statistics',
  'aggregate_data',
  'analyze_time_series',
  'detect_data_quality_issues',
  'filter_and_preview_rows',
  'compute_correlations',
  'statistical_suite',
]);

function isRetryable(err: unknown): boolean {
  if ((err as { retryable?: boolean })?.retryable === true) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|overloaded)\b/i.test(msg);
}

async function callJsonGemini<T>(params: {
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  agentRole: AgentRoleId;
  category?: AITaskCategory;
  task?: AITaskType;
  provider?: AIProviderId;
}): Promise<{ data: T; provider: string; model: string }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await generateJsonWithAI<T>({
        agentRole: params.agentRole,
        category: params.category,
        task: params.task,
        provider: params.provider,
        mode: params.provider ? 'manual' : 'auto',
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        schema: params.schema,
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

function runPythonJson(
  scriptPath: string,
  cliArgs: string[],
  stdinPayload: Record<string, unknown>,
  timeoutMs = 45_000
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      'python3',
      [scriptPath, ...cliArgs],
      { timeout: timeoutMs, maxBuffer: 15 * 1024 * 1024, env: getSanitizedPythonEnv() },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            error: parsePythonStderr(stderr, 'Falha ao executar processo Python.'),
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as Record<string, unknown>;
          if (!parsed.ok) {
            resolve({ ok: false, error: String(parsed.error || 'Erro retornado pelo script Python.') });
            return;
          }
          resolve({ ok: true, data: parsed });
        } catch {
          resolve({ ok: false, error: 'Resposta inválida do processo Python.' });
        }
      }
    );
    child.stdin?.write(JSON.stringify(stdinPayload));
    child.stdin?.end();
  });
}

const AGENT_NAMES: Record<AgentRoleId, string> = {
  orchestrator: 'Agente Orquestrador',
  sql_agent: 'Agente SQL',
  python_agent: 'Agente Python',
  viz_agent: 'Agente Visualização',
  analyst_agent: 'Agente Analista',
};

function makeStepRecorder(steps: AgentStepRecord[]) {
  return (step: Omit<AgentStepRecord, 'id' | 'agentName'>) => {
    steps.push({
      id: `st_${crypto.randomBytes(4).toString('hex')}`,
      agentName: AGENT_NAMES[step.agent],
      ...step,
    });
  };
}

function parseJsonObject(raw?: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function resolveChartType(
  preferred: ChartSpec['chartType'] | undefined,
  fallback: ChartSpec['chartType'],
  pointCount: number
): ChartSpec['chartType'] {
  const chartType = preferred || fallback;
  return chartType === 'pie' && pointCount > 6 ? 'bar' : chartType;
}

function makeLogger(logs: AgentLogEntry[]) {
  return (agent: AgentRoleId, level: AgentLogEntry['level'], message: string) => {
    logs.push({
      id: `log_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      level,
      agent,
      message,
    });
  };
}

function truncateMatrix(rows: (string | number | boolean | null)[][], limit = 15): (string | number)[][] {
  return rows.slice(0, limit).map((row) =>
    row.map((v) => {
      if (v === null || v === undefined) return 'NULL';
      if (typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
      return String(v);
    })
  );
}

function buildChartFromRealOutputs(
  plan: ExecutionPlan,
  sqlResult?: SqlAgentOutput,
  pythonResult?: PythonAgentOutput
): ChartSpec | undefined {
  // 1. Se a ferramenta Python já retornou um gráfico real estruturado
  if (pythonResult && !pythonResult.error) {
    const pyChart = pythonResult.result.chart as
      | { title?: string; chartType?: 'bar' | 'area'; primaryLabel?: string; data?: { label: string; primary: number }[] }
      | undefined;
    if (pyChart && Array.isArray(pyChart.data) && pyChart.data.length > 0) {
      const cleanData = pyChart.data
        .filter((d) => typeof d.primary === 'number' && Number.isFinite(d.primary))
        .slice(0, 12);
      if (cleanData.length > 0) {
        return {
          title: pyChart.title || plan.vizGoal || 'Visualização dos dados',
          chartType: resolveChartType(plan.preferredChartType, pyChart.chartType || 'bar', cleanData.length),
          primaryLabel: pyChart.primaryLabel || 'Valor',
          data: cleanData,
        };
      }
    }
  }

  // 2. Caso contrário, tenta construir gráfico real diretamente do resultado SQL (col textual + col numérica)
  if (sqlResult && !sqlResult.error && sqlResult.columns.length >= 2 && sqlResult.rows.length > 0) {
    let labelIdx = -1;
    let numIdx = -1;
    for (let c = 0; c < sqlResult.columns.length; c++) {
      const values = sqlResult.rows.map((r) => r[c]).filter((v) => v !== null && v !== undefined);
      if (values.length === 0) continue;
      const numericRatio = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).length / values.length;
      if (numericRatio >= 0.8 && numIdx === -1) {
        numIdx = c;
      } else if (numericRatio < 0.5 && labelIdx === -1) {
        labelIdx = c;
      }
    }
    if (labelIdx === -1 && numIdx !== 0) labelIdx = 0;
    if (labelIdx !== -1 && numIdx !== -1) {
      const data = sqlResult.rows
        .slice(0, 12)
        .map((r) => ({
          label: String(r[labelIdx] ?? '—').slice(0, 18),
          primary: typeof r[numIdx] === 'number' ? Number(r[numIdx]) : 0,
        }))
        .filter((d) => Number.isFinite(d.primary));
      if (data.length > 0) {
        return {
          title: plan.vizGoal || `${sqlResult.columns[numIdx]} por ${sqlResult.columns[labelIdx]}`,
          chartType: resolveChartType(plan.preferredChartType, 'bar', data.length),
          primaryLabel: sqlResult.columns[numIdx],
          data,
        };
      }
    }
  }

  return undefined;
}

function deriveRowsUsed(
  sqlResult?: SqlAgentOutput,
  pythonResult?: PythonAgentOutput
): number | null {
  if (sqlResult && !sqlResult.error) return sqlResult.rowCount;
  const result = pythonResult?.result as Record<string, unknown> | undefined;
  if (result) {
    for (const key of ['rowCount', 'filteredRows', 'validRows', 'count', 'matchedRowCount']) {
      const value = result[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
    const table = result.table as { rows?: unknown[] } | undefined;
    if (Array.isArray(table?.rows)) return table.rows.length;
  }
  return null;
}

function buildTableFromOutputs(
  sqlResult?: SqlAgentOutput,
  pythonResult?: PythonAgentOutput
): TableSpec | undefined {
  if (pythonResult && !pythonResult.error) {
    const t = pythonResult.result.table as TableSpec | undefined;
    if (t && Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.length > 0) {
      return { title: t.title, columns: t.columns, rows: t.rows.slice(0, 15) };
    }
  }
  if (sqlResult && !sqlResult.error && sqlResult.columns.length > 0 && sqlResult.rows.length > 0) {
    return {
      title: `Resultado SQL (${sqlResult.rowCount} linha${sqlResult.rowCount === 1 ? '' : 's'})`,
      columns: sqlResult.columns,
      rows: truncateMatrix(sqlResult.rows, 15),
    };
  }
  return undefined;
}

export async function executeMultiAgentAnalysis(params: {
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  datasetMeta?: {
    id: string;
    name: string;
    originalFileName: string;
    sizeLabel: string;
    geminiContext: Record<string, unknown>;
  } | null;
  currentCsvPath?: string | null;
  sqlScriptPath: string;
  analyticsScriptPath: string;
  extraGuidance?: string;
  provider?: AIProviderId;
  officialMetrics?: {
    id: string;
    name: string;
    matchedTerm: string;
    formula: string;
    version: number;
    defaultFilters?: string;
  }[];
  sqlExamples?: {
    id: string;
    question: string;
    correctedSql: string;
    score: number;
  }[];
}): Promise<AnalysisTrace> {
  const overallStart = performance.now();
  const traceId = `trc_${crypto.randomBytes(8).toString('hex')}`;
  const logs: AgentLogEntry[] = [];
  const steps: AgentStepRecord[] = [];
  const log = makeLogger(logs);
  const recordStep = makeStepRecorder(steps);
  const officialMetrics = params.officialMetrics || [];
  const sqlExamples = params.sqlExamples || [];

  const hasDataset = Boolean(
    params.datasetMeta && params.currentCsvPath && fs.existsSync(params.currentCsvPath)
  );

  log('orchestrator', 'info', `Pergunta recebida: "${params.question.slice(0, 120)}"`);
  for (const metric of officialMetrics) {
    log(
      'orchestrator',
      'info',
      `Métrica oficial do glossário citada: ${metric.name} v${metric.version} (${metric.id}) via "${metric.matchedTerm}".`
    );
  }
  for (const example of sqlExamples) {
    log(
      'orchestrator',
      'info',
      `Exemplo de correção aprovada recuperado: ${example.id} (similaridade ${example.score}).`
    );
  }

  if (!hasDataset) {
    log('orchestrator', 'warn', 'Nenhuma base real carregada na sessão. Solicitando importação antes de executar agentes.');
    const noDataMsg =
      'Não há nenhuma base de dados real carregada nesta sessão. Importe um arquivo CSV, XLSX ou XLS na página **Importar dados** para que o Orquestrador possa acionar os agentes SQL, Python, Visualização e Analista sobre seus registros reais.';
    recordStep({
      agent: 'orchestrator',
      title: 'Verificação inicial da base',
      status: 'completed',
      durationMs: Math.round(performance.now() - overallStart),
      toolsUsed: [],
      summary: 'Nenhuma base ativa encontrada na sessão.',
    });
    return {
      id: traceId,
      question: params.question,
      createdAt: new Date().toISOString(),
      status: 'partial',
      retryCount: 0,
      totalDurationMs: Math.round(performance.now() - overallStart),
      model: ORCHESTRATOR_MODEL,
      steps,
      logs,
      metrics: [],
      confidenceSeal: computeConfidenceSeal({
        analystApproved: null,
        rowsUsed: 0,
        caveats: ['Nenhuma base real carregada na sessão.'],
      }),
      finalAnswer: noDataMsg,
    };
  }

  const dsMeta = params.datasetMeta!;
  const csvPath = params.currentCsvPath!;

  // Schema real diretamente do SQLite para o Agente SQL nunca errar nomes de coluna
  const schemaCheck = await runPythonJson(params.sqlScriptPath, [], {
    action: 'schema',
    currentCsv: csvPath,
  });
  const sqliteSchema = schemaCheck.ok ? (schemaCheck.data?.schema as Record<string, unknown>) : null;
  if (schemaCheck.ok) {
    log('orchestrator', 'info', `Metadados carregados da base "${dsMeta.name}" (${dsMeta.sizeLabel}).`);
  } else {
    log('orchestrator', 'warn', `Aviso ao ler schema SQLite: ${schemaCheck.error}`);
  }

  const historyText = params.history
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'Usuário' : 'Assistente'}: ${h.content.slice(0, 300)}`)
    .join('\n');

  /* ---------- ETAPA 1: AGENTE ORQUESTRADOR (planejamento estruturado) ---------- */
  const orchStart = performance.now();
  let plan: ExecutionPlan;
  let orchestratorModel = ORCHESTRATOR_MODEL;
  let orchestratorProvider: string | undefined = params.provider;
  try {
    const planResult = await callJsonGemini<ExecutionPlan>({
      agentRole: 'orchestrator',
      category: 'complex_reasoning',
      provider: params.provider,
      systemInstruction: [
        'Você é o AGENTE ORQUESTRADOR de uma plataforma profissional de análise de dados.',
        'Analise a pergunta do usuário em português, os metadados reais da tabela "dados" e o histórico recente.',
        'Defina um plano enxuto e real indicando quais agentes especializados acionar:',
        '- Agente SQL (requiresSql): ótimo para filtrar, listar, conferir totais exatos, agrupamentos e rankings tabulares.',
        '- Agente Python (requiresPython): escolha EXATAMENTE UMA ferramenta entre:',
        '  get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations, statistical_suite (média, mediana, moda, soma, contagem, desvio padrão, variância, anomalias IQR/Z-score e tendência linear SciPy; requer {"column":"..."}).',
        '  Preencha pythonArgsJson como uma string JSON válida contendo apenas argumentos compatíveis com colunas REAIS da base.',
        '- Agente Visualização (requiresVisualization): true quando houver comparação, ranking, série temporal ou distribuição que faça sentido exibir em gráfico.',
        '- Se faltarem colunas na base para responder à pergunta, preencha missingDataWarning claramente.',
        'NUNCA invente nomes de colunas que não existam nos metadados.',
      ].join('\n'),
      prompt: [
        `PERGUNTA: ${params.question}`,
        params.extraGuidance ? `ORIENTAÇÃO EXTRA PARA REEXECUÇÃO: ${params.extraGuidance}` : '',
        historyText ? `HISTÓRICO RECENTE:\n${historyText}` : '',
        `BASE ATIVA: ${dsMeta.name} (${dsMeta.originalFileName})`,
        `METADADOS E SCHEMA REAL:\n${JSON.stringify({ geminiContext: dsMeta.geminiContext, sqliteSchema })}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: {
        type: 'object',
        properties: {
          intent: { type: 'string' },
          rationale: { type: 'string' },
          requiresSql: { type: 'boolean' },
          sqlGoal: { type: 'string' },
          requiresPython: { type: 'boolean' },
          pythonTool: { type: 'string' },
          pythonGoal: { type: 'string' },
          pythonArgsJson: { type: 'string' },
          requiresVisualization: { type: 'boolean' },
          vizGoal: { type: 'string' },
          preferredChartType: { type: 'string', enum: ['bar', 'area', 'pie'] },
          missingDataWarning: { type: 'string' },
        },
        required: ['intent', 'rationale', 'requiresSql', 'requiresPython', 'requiresVisualization'],
      },
    });
    plan = planResult.data;
    orchestratorModel = planResult.model;
    orchestratorProvider = planResult.provider;
    log('orchestrator', 'info', `Provedor de IA do planejamento: ${planResult.provider} (${planResult.model}).`);

    const rawArgsStr = (plan as unknown as { pythonArgsJson?: string }).pythonArgsJson;
    plan.pythonArgs = parseJsonObject(rawArgsStr);

    if (plan.requiresPython && (!plan.pythonTool || !ALLOWED_PYTHON_TOOLS.has(plan.pythonTool))) {
      plan.pythonTool = 'get_descriptive_statistics';
    }

    recordStep({
      agent: 'orchestrator',
      title: 'Interpretação e planejamento',
      status: 'completed',
      durationMs: Math.round(performance.now() - orchStart),
      toolsUsed: ['get_dataset_metadata'],
      summary: plan.intent,
      outputPreview: {
        rationale: plan.rationale,
        requiresSql: plan.requiresSql,
        requiresPython: plan.requiresPython,
        pythonTool: plan.pythonTool,
        requiresVisualization: plan.requiresVisualization,
        missingDataWarning: plan.missingDataWarning || undefined,
      },
    });
    log(
      'orchestrator',
      'success',
      `Plano definido: SQL=${plan.requiresSql ? 'Sim' : 'Não'}, Python=${plan.requiresPython ? plan.pythonTool : 'Não'}, Gráfico=${plan.requiresVisualization ? plan.preferredChartType || 'bar' : 'Não'}.`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha no planejamento do Agente Orquestrador.';
    log('orchestrator', 'error', msg);
    recordStep({
      agent: 'orchestrator',
      title: 'Interpretação e planejamento',
      status: 'failed',
      durationMs: Math.round(performance.now() - orchStart),
      toolsUsed: [],
      summary: msg,
      error: msg,
    });
    throw err;
  }

  /* Helper para rodar o Agente SQL com retry automático de sintaxe */
  const runSqlAgent = async (goal: string, extraHint?: string): Promise<SqlAgentOutput> => {
    const sqlStart = performance.now();
    let lastError = '';
    let lastSql = '';
    let attempts = 0;

    for (let i = 0; i < MAX_SQL_ATTEMPTS; i++) {
      attempts = i + 1;
      log('sql_agent', 'info', i === 0 ? `Gerando consulta SQL: ${goal}` : `Corrigindo consulta SQL (tentativa ${attempts}): ${lastError}`);

      const sqlGen = (
        await callJsonGemini<{ sql: string; explanation: string }>({
          agentRole: 'sql_agent',
          category: 'sql_generation',
          task: 'generate_sql',
          provider: params.provider,
          systemInstruction: [
            'Você é o AGENTE SQL especializado em SQLite somente leitura.',
            'Escreva UMA única consulta SELECT ou WITH ... SELECT válida para a tabela chamada exatamente "dados".',
            'Use aspas duplas em nomes de colunas que contenham espaços ou caracteres especiais.',
            'NUNCA use DROP, DELETE, UPDATE, INSERT, ALTER, CREATE, PRAGMA ou múltiplos statements.',
            'Limite resultados com LIMIT (máximo 50).',
          ].join('\n'),
          prompt: [
            `OBJETIVO SQL: ${goal}`,
            `PERGUNTA ORIGINAL: ${params.question}`,
            extraHint ? `ORIENTAÇÃO DE REEXECUÇÃO: ${extraHint}` : '',
            lastError ? `ERRO DA TENTATIVA ANTERIOR: ${lastError}\nSQL ANTERIOR: ${lastSql}` : '',
            officialMetrics.length > 0
              ? `MÉTRICAS OFICIAIS DO GLOSSÁRIO (a pergunta cita estas métricas; use a fórmula oficial, adaptando apenas o nome da tabela para "dados" e colunas inexistentes):\n${officialMetrics
                  .map(
                    (m) =>
                      `- ${m.name} (v${m.version}, termo citado: "${m.matchedTerm}"): ${m.formula}${
                        m.defaultFilters ? ` | filtros padrão: ${m.defaultFilters}` : ''
                      }`
                  )
                  .join('\n')}`
              : '',
            sqlExamples.length > 0
              ? `EXEMPLOS DE CORREÇÕES APROVADAS (pergunta → SQL correto; use como referência de lógica e estilo, adaptando a tabela real para "dados"):\n${sqlExamples
                  .map(
                    (e) =>
                      `- PERGUNTA: ${e.question}\n  SQL CORRETO: ${e.correctedSql}\n  SIMILARIDADE: ${e.score}`
                  )
                  .join('\n')}`
              : '',
            `SCHEMA REAL DA TABELA "dados":\n${JSON.stringify(sqliteSchema || dsMeta.geminiContext)}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
          schema: {
            type: 'object',
            properties: {
              sql: { type: 'string' },
              explanation: { type: 'string' },
            },
            required: ['sql', 'explanation'],
          },
        })
      ).data;

      lastSql = sqlGen.sql;
      const execRes = await runPythonJson(params.sqlScriptPath, [], {
        action: 'query',
        currentCsv: csvPath,
        sql: lastSql,
      });

      if (execRes.ok && execRes.data) {
        const out: SqlAgentOutput = {
          sql: String(execRes.data.sql || lastSql),
          columns: (execRes.data.columns as string[]) || [],
          rows: (execRes.data.rows as (string | number | boolean | null)[][]) || [],
          rowCount: Number(execRes.data.rowCount || 0),
          truncated: Boolean(execRes.data.truncated),
          executionMs: Number(execRes.data.executionMs || 0),
          attempts,
        };
        log('sql_agent', 'success', `SQL executado (${out.rowCount} linhas em ${out.executionMs} ms, tentativa ${attempts}).`);
        recordStep({
          agent: 'sql_agent',
          title: extraHint ? 'Reexecução de consulta SQL' : 'Consulta SQL validada',
          status: attempts > 1 || extraHint ? 'retried' : 'completed',
          durationMs: Math.round(performance.now() - sqlStart),
          toolsUsed: ['sqlite_readonly_engine'],
          summary: `${out.rowCount} linha(s) retornada(s) em ${out.executionMs} ms`,
          inputPreview: { goal, sql: out.sql, attempts },
          outputPreview: { columns: out.columns, sampleRows: out.rows.slice(0, 6) },
        });
        return out;
      }

      lastError = execRes.error || 'Erro desconhecido ao executar SQL.';
      log('sql_agent', 'warn', `Falha SQL na tentativa ${attempts}: ${lastError}`);
    }

    const failedOut: SqlAgentOutput = {
      sql: lastSql,
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs: Math.round(performance.now() - sqlStart),
      attempts,
      error: lastError,
    };
    recordStep({
      agent: 'sql_agent',
      title: 'Consulta SQL',
      status: 'failed',
      durationMs: Math.round(performance.now() - sqlStart),
      toolsUsed: ['sqlite_readonly_engine'],
      summary: `Falha após ${attempts} tentativas: ${lastError}`,
      inputPreview: { goal, sql: lastSql },
      error: lastError,
    });
    return failedOut;
  };

  /* Helper para rodar o Agente Python (Pandas) */
  const runPythonAgent = async (
    toolName: string,
    args: Record<string, unknown>,
    isRetry = false
  ): Promise<PythonAgentOutput> => {
    const pyStart = performance.now();
    const safeTool = ALLOWED_PYTHON_TOOLS.has(toolName) ? toolName : 'get_descriptive_statistics';
    log('python_agent', 'info', `${isRetry ? 'Reexecutando' : 'Executando'} ferramenta Pandas "${safeTool}".`);

    const pyRes = await runPythonJson(params.analyticsScriptPath, ['--tool', safeTool], {
      currentCsv: csvPath,
      arguments: args,
    });

    const elapsed = Math.round(performance.now() - pyStart);
    if (pyRes.ok && pyRes.data) {
      const resultObj = (pyRes.data.result as Record<string, unknown>) || {};
      const toolErr = typeof resultObj.error === 'string' ? resultObj.error : undefined;
      if (toolErr) {
        log('python_agent', 'warn', `Ferramenta "${safeTool}" retornou aviso: ${toolErr}`);
      } else {
        log('python_agent', 'success', `Ferramenta "${safeTool}" concluída em ${elapsed} ms.`);
      }
      recordStep({
        agent: 'python_agent',
        title: isRetry ? `Reexecução Pandas (${safeTool})` : `Análise Pandas (${safeTool})`,
        status: toolErr ? 'failed' : isRetry ? 'retried' : 'completed',
        durationMs: elapsed,
        toolsUsed: [safeTool],
        summary: toolErr || `Cálculos reais concluídos em ${elapsed} ms`,
        inputPreview: args,
        outputPreview: {
          ...resultObj,
          chart: resultObj.chart ? '[gráfico estruturado]' : undefined,
        },
        error: toolErr,
      });
      return { tool: safeTool, arguments: args, result: resultObj, durationMs: elapsed, error: toolErr };
    }

    const errMsg = pyRes.error || 'Erro ao executar ferramenta Python.';
    log('python_agent', 'error', errMsg);
    recordStep({
      agent: 'python_agent',
      title: `Análise Pandas (${safeTool})`,
      status: 'failed',
      durationMs: elapsed,
      toolsUsed: [safeTool],
      summary: errMsg,
      inputPreview: args,
      error: errMsg,
    });
    return { tool: safeTool, arguments: args, result: {}, durationMs: elapsed, error: errMsg };
  };

  /* ---------- EXECUÇÃO INICIAL DOS AGENTES ---------- */
  let sqlResult: SqlAgentOutput | undefined;
  let pythonResult: PythonAgentOutput | undefined;
  let chart: ChartSpec | undefined;
  let table: TableSpec | undefined;
  let analyst: AnalystVerification | undefined;
  let retryCount = 0;

  if (plan.requiresSql) {
    sqlResult = await runSqlAgent(plan.sqlGoal || params.question, params.extraGuidance);
  } else {
    recordStep({
      agent: 'sql_agent',
      title: 'Consulta SQL',
      status: 'skipped',
      durationMs: 0,
      toolsUsed: [],
      summary: 'Dispensado pelo Orquestrador para esta solicitação.',
    });
  }

  if (plan.requiresPython) {
    pythonResult = await runPythonAgent(
      plan.pythonTool || 'get_descriptive_statistics',
      plan.pythonArgs || {}
    );
  } else {
    recordStep({
      agent: 'python_agent',
      title: 'Análise estatística Python',
      status: 'skipped',
      durationMs: 0,
      toolsUsed: [],
      summary: 'Dispensado pelo Orquestrador para esta solicitação.',
    });
  }

  /* ---------- CICLO VISUALIZAÇÃO + VERIFICAÇÃO DO ANALISTA (com reexecução real!) ---------- */
  for (let round = 0; round <= MAX_ORCHESTRATOR_RETRIES; round++) {
    const vizStart = performance.now();
    if (plan.requiresVisualization) {
      chart = buildChartFromRealOutputs(plan, sqlResult, pythonResult);
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (chart) {
        log('viz_agent', 'success', `Gráfico "${chart.chartType}" gerado com ${chart.data.length} ponto(s) reais.`);
        recordStep({
          agent: 'viz_agent',
          title: round > 0 ? 'Atualização do gráfico' : 'Geração de visualização',
          status: round > 0 ? 'retried' : 'completed',
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: ['chart_spec_builder'],
          summary: `Gráfico ${chart.chartType} (${chart.data.length} pontos reais)`,
          outputPreview: { title: chart.title, chartType: chart.chartType, points: chart.data.length },
        });
      } else {
        log('viz_agent', 'warn', 'Não houve série numérica tabular suficiente para gerar gráfico.');
        recordStep({
          agent: 'viz_agent',
          title: 'Geração de visualização',
          status: 'skipped',
          durationMs: Math.round(performance.now() - vizStart),
          toolsUsed: [],
          summary: 'Dados insuficientes para plotagem automática.',
        });
      }
    } else {
      table = buildTableFromOutputs(sqlResult, pythonResult);
      if (round === 0) {
        recordStep({
          agent: 'viz_agent',
          title: 'Geração de visualização',
          status: 'skipped',
          durationMs: 0,
          toolsUsed: [],
          summary: 'Não solicitado pelo plano do Orquestrador.',
        });
      }
    }

    const analystStart = performance.now();
    analyst = (
      await callJsonGemini<AnalystVerification>({
        agentRole: 'analyst_agent',
        category: 'statistical_interpretation',
        task: 'interpret_results',
        provider: params.provider,
        systemInstruction: [
        'Você é o AGENTE ANALISTA responsável por AUDITAR os resultados reais produzidos pelos agentes SQL e Python e redigir a resposta final em português do Brasil.',
        'REGRAS ESTRITAS:',
        '1. NUNCA invente números, nomes, datas ou conclusões. Use somente os números reais presentes nos outputs recebidos.',
        '2. Verifique se algum agente retornou erro, resultado vazio inesperado ou inconsistência entre SQL e Python.',
        '3. Se um agente falhou ou retornou 0 linhas por filtro/coluna ajustável E ainda houver possibilidade de corrigir, marque needsRetry=true, retryTarget="sql" ou "python", e forneça retryGuidance claro.',
        '4. Se não houver dados ou colunas suficientes na base (missingDataWarning ou coluna inexistente), NÃO peça retry inútil; marque approved=true, needsRetry=false e explique claramente a limitação e quais colunas existem.',
        '5. Escreva finalAnswer de modo claro, executivo e direto, usando formatação brasileira de números (ex.: 1.234,56).',
        '6. Inclua até 4 indicadores reais em metrics (label + value).',
      ].join('\n'),
      prompt: [
        `PERGUNTA ORIGINAL: ${params.question}`,
        `RODADA DE VERIFICAÇÃO: ${round + 1} de ${MAX_ORCHESTRATOR_RETRIES + 1}`,
        `PLANO DO ORQUESTRADOR: ${JSON.stringify(plan)}`,
        sqlResult ? `RESULTADO REAL DO AGENTE SQL:\n${JSON.stringify({ sql: sqlResult.sql, rowCount: sqlResult.rowCount, columns: sqlResult.columns, rows: sqlResult.rows.slice(0, 20), error: sqlResult.error })}` : 'AGENTE SQL: não acionado',
        pythonResult ? `RESULTADO REAL DO AGENTE PYTHON:\n${JSON.stringify({ tool: pythonResult.tool, args: pythonResult.arguments, error: pythonResult.error, result: pythonResult.result })}` : 'AGENTE PYTHON: não acionado',
        chart ? `GRÁFICO GERADO: ${JSON.stringify({ title: chart.title, chartType: chart.chartType, points: chart.data.length })}` : 'GRÁFICO: nenhum',
      ].join('\n\n'),
      schema: {
        type: 'object',
        properties: {
          approved: { type: 'boolean' },
          needsRetry: { type: 'boolean' },
          retryTarget: { type: 'string', enum: ['sql', 'python', 'none'] },
          retryReason: { type: 'string' },
          retryGuidance: { type: 'string' },
          issuesFound: { type: 'array', items: { type: 'string' } },
          finalAnswer: { type: 'string' },
          metrics: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                value: { type: 'string' },
              },
              required: ['label', 'value'],
            },
          },
        },
        required: ['approved', 'needsRetry', 'issuesFound', 'finalAnswer', 'metrics'],
        },
      })
    ).data;

    const willRetry =
      round < MAX_ORCHESTRATOR_RETRIES &&
      analyst.needsRetry &&
      (analyst.retryTarget === 'sql' || analyst.retryTarget === 'python');

    recordStep({
      agent: 'analyst_agent',
      title: willRetry ? 'Revisão crítica (reexecução solicitada)' : 'Auditoria e síntese final',
      status: willRetry ? 'retried' : analyst.approved ? 'completed' : 'failed',
      durationMs: Math.round(performance.now() - analystStart),
      toolsUsed: ['consistency_verifier'],
      summary: willRetry
        ? `Nova execução solicitada (${analyst.retryTarget}): ${analyst.retryReason || 'ajustar análise'}`
        : analyst.approved
        ? 'Resultados verificados e aprovados.'
        : 'Ressalvas encontradas na análise.',
      outputPreview: {
        approved: analyst.approved,
        issuesFound: analyst.issuesFound,
        retryTarget: analyst.retryTarget,
        retryReason: analyst.retryReason,
      },
    });

    if (willRetry) {
      retryCount++;
      log(
        'orchestrator',
        'warn',
        `Agente Analista solicitou reexecução de ${analyst.retryTarget?.toUpperCase()}: ${analyst.retryReason || 'inconsistência detectada'}.`
      );
      if (analyst.retryTarget === 'sql') {
        sqlResult = await runSqlAgent(
          plan.sqlGoal || params.question,
          analyst.retryGuidance || analyst.retryReason
        );
      } else {
        // Replaneja ferramenta e argumentos Python reais com base na orientação do Analista
        let nextTool = plan.pythonTool || 'get_descriptive_statistics';
        let nextArgs = plan.pythonArgs || {};
        try {
          const replan = (
            await callJsonGemini<{ tool: string; argsJson: string }>({
              agentRole: 'orchestrator',
              category: 'complex_reasoning',
              provider: params.provider,
              systemInstruction: [
                'Você é o AGENTE ORQUESTRADOR ajustando uma chamada Python/Pandas após revisão do Agente Analista.',
                'Escolha EXATAMENTE UMA ferramenta entre: get_dataset_metadata, get_descriptive_statistics, aggregate_data, analyze_time_series, detect_data_quality_issues, filter_and_preview_rows, compute_correlations, statistical_suite.',
                'Forneça argsJson (string JSON válida) somente com colunas reais da base.',
              ].join('\n'),
              prompt: [
                `PERGUNTA: ${params.question}`,
                `ORIENTAÇÃO DO ANALISTA: ${analyst.retryGuidance || analyst.retryReason || 'corrigir argumentos'}`,
                `CHAMADA ANTERIOR: ${JSON.stringify({ tool: pythonResult?.tool, args: pythonResult?.arguments, error: pythonResult?.error })}`,
                `METADADOS REAIS:\n${JSON.stringify(dsMeta.geminiContext)}`,
              ].join('\n\n'),
              schema: {
                type: 'object',
                properties: {
                  tool: { type: 'string' },
                  argsJson: { type: 'string' },
                },
                required: ['tool', 'argsJson'],
              },
            })
          ).data;
          if (ALLOWED_PYTHON_TOOLS.has(replan.tool)) {
            nextTool = replan.tool;
          }
          nextArgs = parseJsonObject(replan.argsJson);
        } catch (replanErr) {
          log('orchestrator', 'warn', `Não foi possível replanejar Python; repetindo ferramenta atual: ${replanErr instanceof Error ? replanErr.message : 'erro'}`);
        }
        pythonResult = await runPythonAgent(nextTool, nextArgs, true);
      }
      continue;
    }

    log('analyst_agent', 'success', 'Síntese final validada e entregue ao Orquestrador.');
    break;
  }

  const totalDurationMs = Math.round(performance.now() - overallStart);
  const hasAnyError = Boolean(sqlResult?.error && pythonResult?.error);
  const status: AnalysisTrace['status'] = hasAnyError
    ? 'failed'
    : sqlResult?.error || pythonResult?.error
    ? 'partial'
    : 'completed';

  log('orchestrator', 'success', `Fluxo multiagente finalizado em ${totalDurationMs} ms (status: ${status}, reexecuções: ${retryCount}).`);

  const confidenceSeal = computeConfidenceSeal({
    analystApproved: analyst ? analyst.approved : null,
    analystNeedsRetry: analyst?.needsRetry,
    analystIssuesCount: analyst?.issuesFound?.length ?? 0,
    retryCount,
    rowsUsed: deriveRowsUsed(sqlResult, pythonResult),
    officialMetricsUsed: officialMetrics.map((m) => ({ name: m.name, version: m.version })),
    correctionExamplesUsed: sqlExamples.length,
    caveats: [
      sqlResult?.error ? `Erro do agente SQL: ${sqlResult.error}` : '',
      pythonResult?.error ? `Erro do agente Python: ${pythonResult.error}` : '',
    ].filter(Boolean),
    errorCount: steps.filter((s) => s.status === 'failed').length,
  });

  return {
    id: traceId,
    question: params.question,
    datasetId: dsMeta.id,
    datasetName: dsMeta.name,
    createdAt: new Date().toISOString(),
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
      matchedTerm: m.matchedTerm,
    })),
    correctionLineage: sqlExamples.map((e) => ({ id: e.id, score: e.score })),
    confidenceSeal,
    finalAnswer: analyst?.finalAnswer || 'Não foi possível concluir a síntese dos resultados.',
  };
}
