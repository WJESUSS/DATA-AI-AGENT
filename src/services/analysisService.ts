import {
  AnalysisIndicator,
  AnalysisRun,
  ApiResult,
  ChatAttachment,
  ChatMessage,
  ChartPoint,
  DatasetRecord,
  PythonCell,
  SqlExecutionRecord,
} from '../types/platform';
import { getCategoricalColumns, getNumericColumns } from './dataParser';
import { runMultiAgentAnalysis } from './agentsApi';
import { AIProviderId } from '../types/ai';
import { formatCompactNumber, formatNumber, uid } from '../utils/formatters';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runRealAnalysisRun(
  prompt: string,
  dataset: DatasetRecord,
  mode: 'ia' | 'sql' | 'python' = 'ia',
  provider: AIProviderId | 'auto' = 'auto'
): Promise<ApiResult<AnalysisRun>> {
  const start = performance.now();
  const trimmed = prompt.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Digite uma pergunta ou objetivo de análise antes de executar.',
      durationMs: Math.round(performance.now() - start),
    };
  }
  if (!dataset.isBackendStored) {
    return {
      ok: false,
      error:
        'Importe um arquivo CSV, XLSX ou XLS real nesta página (ou em Importar dados) para executar análises com Gemini, SQL e Python sobre dados efetivos.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  try {
    const modeHint =
      mode === 'sql'
        ? 'Priorize o uso do Agente SQL para extrair e validar os resultados tabulares.'
        : mode === 'python'
        ? 'Priorize o uso do Agente Python (Pandas/SciPy) para cálculos estatísticos.'
        : undefined;

    const { trace } = await runMultiAgentAnalysis({
      question: trimmed,
      datasetId: dataset.id,
      extraGuidance: modeHint,
      syncChat: false,
      provider,
    });

    const indicators: AnalysisIndicator[] = (trace.metrics || []).map((m) => ({
      label: m.label,
      value: m.value,
      direction: 'neutral',
    }));

    if (indicators.length === 0) {
      indicators.push({
        label: 'Registros da base',
        value: formatNumber(dataset.rowCount),
        delta: `${dataset.columnCount} colunas`,
        direction: 'neutral',
      });
    }

    const codeSnippet = trace.sqlResult?.sql
      ? { language: 'sql' as const, code: trace.sqlResult.sql }
      : trace.pythonResult?.tool
      ? {
          language: 'python' as const,
          code: `# Ferramenta executada: ${trace.pythonResult.tool}\n# Argumentos: ${JSON.stringify(trace.pythonResult.arguments, null, 2)}`,
        }
      : undefined;

    const findings =
      trace.analyst?.issuesFound && trace.analyst.issuesFound.length > 0
        ? trace.analyst.issuesFound
        : trace.steps
            .filter((s) => s.status === 'completed' || s.status === 'retried')
            .map((s) => `${s.agentName}: ${s.summary}`);

    const run: AnalysisRun = {
      id: trace.id,
      title: trimmed.length > 68 ? `${trimmed.slice(0, 68)}…` : trimmed,
      prompt: trimmed,
      datasetId: dataset.id,
      datasetName: dataset.name,
      mode,
      summary: trace.finalAnswer,
      findings,
      indicators,
      chartTitle: trace.chart?.title || 'Visualização dos dados analisados',
      chartType: trace.chart?.chartType || 'bar',
      chartSeriesLabels: { primary: trace.chart?.primaryLabel || 'Valor' },
      chartData: trace.chart?.data || [],
      codeSnippet,
      createdAt: trace.createdAt,
      durationMs: trace.totalDurationMs,
      status: trace.status === 'failed' ? 'failed' : 'completed',
      errorMessage: trace.error,
      provider: trace.provider,
      model: trace.model,
    };

    return {
      ok: true,
      data: run,
      durationMs: trace.totalDurationMs,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao executar análise no servidor.',
      durationMs: Math.round(performance.now() - start),
    };
  }
}

function computeBasicStats(dataset: DatasetRecord, numCol: string) {
  const values = dataset.rows
    .map((r) => r[numCol])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (values.length === 0) {
    return { sum: 0, avg: 0, min: 0, max: 0, count: 0 };
  }
  const sum = values.reduce((acc, v) => acc + v, 0);
  const avg = sum / values.length;
  return {
    sum,
    avg,
    min: Math.min(...values),
    max: Math.max(...values),
    count: values.length,
  };
}

function buildChartFromDataset(dataset: DatasetRecord): {
  points: ChartPoint[];
  labelCol: string;
  primaryCol: string;
  secondaryCol?: string;
} {
  const nums = getNumericColumns(dataset);
  const cats = getCategoricalColumns(dataset);
  const labelCol = cats[0] || dataset.columns[0]?.name || 'Item';
  const primaryCol = nums[0] || '';
  const secondaryCol = nums[1];

  const points: ChartPoint[] = dataset.rows.slice(0, 12).map((row, idx) => ({
    label: String(row[labelCol] ?? `Linha ${idx + 1}`).slice(0, 14),
    primary: typeof row[primaryCol] === 'number' ? Number(row[primaryCol]) : idx + 1,
    secondary:
      secondaryCol && typeof row[secondaryCol] === 'number'
        ? Number(row[secondaryCol])
        : undefined,
  }));

  return { points, labelCol, primaryCol: primaryCol || 'Valor', secondaryCol };
}

/**
 * Executa análise estruturada no modo local (Etapa 1).
 * Na Etapa 2, basta substituir o corpo pela chamada fetch(PLATFORM_CONFIG.endpoints.analysis).
 */
export async function runAiAnalysis(
  prompt: string,
  dataset: DatasetRecord,
  mode: 'ia' | 'sql' | 'python' = 'ia'
): Promise<ApiResult<AnalysisRun>> {
  const start = performance.now();
  await delay(850);

  if (!prompt.trim()) {
    return {
      ok: false,
      error: 'Digite uma pergunta ou objetivo de análise antes de executar.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  const nums = getNumericColumns(dataset);
  const { points, labelCol, primaryCol, secondaryCol } = buildChartFromDataset(dataset);
  const primaryStats = primaryCol ? computeBasicStats(dataset, primaryCol) : null;

  const indicators: AnalysisIndicator[] = [
    {
      label: 'Registros analisados',
      value: formatNumber(dataset.rowCount),
      delta: `${dataset.columnCount} colunas`,
      direction: 'neutral',
    },
    ...(primaryStats && primaryStats.count > 0
      ? [
          {
            label: `Total (${primaryCol})`,
            value: formatCompactNumber(Math.round(primaryStats.sum)),
            direction: 'up' as const,
          },
          {
            label: `Média (${primaryCol})`,
            value: formatCompactNumber(Number(primaryStats.avg.toFixed(1))),
            direction: 'neutral' as const,
          },
          {
            label: `Máximo (${primaryCol})`,
            value: formatCompactNumber(Math.round(primaryStats.max)),
            direction: 'up' as const,
          },
        ]
      : [
          { label: 'Colunas numéricas', value: String(nums.length), direction: 'neutral' as const },
          { label: 'Status do schema', value: 'Válido', direction: 'up' as const },
        ]),
  ];

  const topPoint = [...points].sort((a, b) => b.primary - a.primary)[0];
  const lowPoint = [...points].sort((a, b) => a.primary - b.primary)[0];

  const chartType: AnalysisRun['chartType'] =
    /distribui|participa|propor|pizza/i.test(prompt)
      ? 'pie'
      : /compara|ranking|top|categoria|segmento/i.test(prompt)
      ? 'bar'
      : 'area';

  const summary =
    primaryStats && topPoint
      ? `Com base em ${formatNumber(dataset.rowCount)} registros da base "${dataset.name}", o maior destaque em "${primaryCol}" ocorre em "${topPoint.label}" (${formatNumber(topPoint.primary)}), enquanto o menor patamar aparece em "${lowPoint?.label}" (${formatNumber(lowPoint?.primary ?? 0)}). Este diagnóstico foi calculado localmente sobre os dados disponíveis no ambiente e já está pronto para ser aprofundado via Gemini.`
      : `Estrutura da base "${dataset.name}" validada com ${dataset.rowCount} registros e ${dataset.columnCount} colunas. Pronto para integração com modelo de linguagem e execução analítica no backend.`;

  const findings = [
    `Dimensão principal identificada: "${labelCol}" com ${dataset.rows.length} amostras visíveis no preview.`,
    primaryStats && primaryStats.count > 0
      ? `Amplitude de "${primaryCol}": entre ${formatNumber(primaryStats.min)} e ${formatNumber(primaryStats.max)}.`
      : 'Nenhuma coluna numérica detectada; análise baseada em contagem e cardinalidade.',
    secondaryCol
      ? `Correlação visual disponível comparando "${primaryCol}" e "${secondaryCol}".`
      : 'Adicione mais métricas numéricas para análise multivariada.',
  ];

  const safeTable = dataset.schemaName.includes('.')
    ? dataset.schemaName
    : dataset.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');

  const codeSnippet: AnalysisRun['codeSnippet'] =
    mode === 'python'
      ? {
          language: 'python',
          code: `import pandas as pd\n\ndf = load_dataset("${dataset.id}")\nresumo = df.groupby("${labelCol}")["${primaryCol || 'valor'}"].agg(["count", "mean", "sum"])\nprint(resumo.sort_values("sum", ascending=False).head(10))`,
        }
      : {
          language: 'sql',
          code: `SELECT ${labelCol},\n       COUNT(*) AS registros${primaryCol ? `,\n       SUM(${primaryCol}) AS total_${primaryCol},\n       ROUND(AVG(${primaryCol}), 2) AS media_${primaryCol}` : ''}\nFROM ${safeTable}\nGROUP BY ${labelCol}\nORDER BY ${primaryCol ? `total_${primaryCol}` : 'registros'} DESC\nLIMIT 10;`,
        };

  const titleClean = prompt.trim().length > 52 ? `${prompt.trim().slice(0, 52)}...` : prompt.trim();

  return {
    ok: true,
    durationMs: Math.round(performance.now() - start),
    data: {
      id: uid('an'),
      title: titleClean,
      prompt: prompt.trim(),
      datasetId: dataset.id,
      datasetName: dataset.name,
      mode,
      summary,
      findings,
      indicators,
      chartTitle: `${primaryCol || 'Volume'} por ${labelCol}`,
      chartType,
      chartSeriesLabels: {
        primary: primaryCol || 'Valor',
        secondary: secondaryCol,
      },
      chartData: points,
      codeSnippet,
      createdAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - start),
      status: 'completed',
    },
  };
}

export async function sendAssistantMessage(
  prompt: string,
  dataset?: DatasetRecord
): Promise<ApiResult<ChatMessage>> {
  const start = performance.now();
  await delay(900);

  if (!prompt.trim()) {
    return {
      ok: false,
      error: 'A mensagem não pode estar vazia.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  const wantsCode = /sql|query|consulta|select|python|pandas|código|codigo|script/i.test(prompt);
  const wantsPython = /python|pandas|numpy|correla|modelo|regress/i.test(prompt);
  const wantsChart = /gráfico|grafico|evolu|compara|ranking|top|tendência|tendencia/i.test(prompt) || !wantsCode;

  const attachments: ChatAttachment[] = [];
  let content = '';

  if (dataset) {
    const nums = getNumericColumns(dataset);
    const { points, labelCol, primaryCol } = buildChartFromDataset(dataset);
    const stats = primaryCol ? computeBasicStats(dataset, primaryCol) : null;
    const top = [...points].sort((a, b) => b.primary - a.primary)[0];

    content = `Analisei a base **${dataset.name}** (${formatNumber(dataset.rowCount)} registros, ${dataset.columnCount} colunas) em relação à sua pergunta.\n\nO principal ponto de atenção está em **${top?.label ?? '—'}**, que lidera **${primaryCol || 'o volume'}** com **${formatNumber(top?.primary ?? 0)}**. Na próxima etapa, esta resposta será alimentada diretamente pelo Gemini via backend seguro.`;

    if (stats && stats.count > 0) {
      attachments.push({
        type: 'metrics',
        metrics: [
          { label: `Total (${primaryCol})`, value: formatCompactNumber(Math.round(stats.sum)), direction: 'up' },
          { label: `Média (${primaryCol})`, value: formatCompactNumber(Number(stats.avg.toFixed(1))), direction: 'neutral' },
          { label: 'Colunas', value: String(dataset.columnCount), direction: 'neutral' },
        ],
      });
    }

    if (wantsChart && points.length > 0) {
      attachments.push({
        type: 'chart',
        title: `${primaryCol || 'Indicador'} por ${labelCol}`,
        chartType: 'bar',
        seriesLabels: { primary: primaryCol || 'Valor' },
        chartData: points.slice(0, 8),
      });
    }

    if (wantsCode) {
      attachments.push(
        wantsPython
          ? {
              type: 'code',
              title: 'Script Python sugerido',
              language: 'python',
              code: `import pandas as pd\n\ndf = dataset.to_dataframe()  # ${dataset.name}\nprint(df.groupby("${labelCol}")["${nums[0] || dataset.columns[0]?.name}"].sum().sort_values(ascending=False))`,
            }
          : {
              type: 'code',
              title: 'Consulta SQL sugerida',
              language: 'sql',
              code: `SELECT ${labelCol}, ${nums.slice(0, 2).join(', ') || '*'}\nFROM ${dataset.schemaName}\nORDER BY ${nums[0] || labelCol} DESC\nLIMIT 10;`,
            }
      );
    }
  } else {
    content =
      'Recebi sua solicitação. Para gerar tabelas, gráficos e queries SQL/Python mais precisas, selecione uma base de dados acima ou importe um arquivo CSV/JSON na área **Importar dados**.';
    attachments.push({
      type: 'code',
      title: 'Exemplo de consulta inicial',
      language: 'sql',
      code: `SELECT table_name, row_count\nFROM information_schema.tables\nWHERE table_schema = 'analytics'\nORDER BY row_count DESC;`,
    });
  }

  return {
    ok: true,
    durationMs: Math.round(performance.now() - start),
    data: {
      id: uid('msg'),
      role: 'assistant',
      content,
      timestamp: new Date().toISOString(),
      datasetId: dataset?.id,
      attachments,
    },
  };
}

/**
 * Executor SQL local (Etapa 1): interpreta SELECT/LIMIT/ORDER BY básicos sobre os dados carregados
 * para oferecer interatividade real antes de conectar ao motor PostgreSQL/SQL no backend.
 */
export async function executeSqlPreview(
  query: string,
  dataset: DatasetRecord
): Promise<ApiResult<SqlExecutionRecord>> {
  const start = performance.now();
  await delay(420);

  const trimmed = query.trim().replace(/;+\s*$/, '');
  if (!trimmed) {
    return {
      ok: false,
      error: 'Escreva uma consulta SQL antes de executar.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  if (!/^select\s+/i.test(trimmed)) {
    return {
      ok: false,
      error: 'No preview local, apenas consultas de leitura iniciadas com SELECT são permitidas.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  if (!/\bfrom\b/i.test(trimmed)) {
    return {
      ok: false,
      error: 'Sintaxe incompleta: cláusula FROM não encontrada.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  const allCols = dataset.columns.map((c) => c.name);
  const selectMatch = trimmed.match(/^select\s+([\s\S]+?)\s+from\s+/i);
  let selectedCols = allCols;

  if (selectMatch) {
    const rawCols = selectMatch[1].trim();
    if (rawCols !== '*') {
      const requested = rawCols
        .split(',')
        .map((c) => c.trim().split(/\s+as\s+/i)[0].trim())
        .filter((c) => !c.includes('('));
      const valid = requested.filter((c) => allCols.includes(c));
      if (valid.length > 0) {
        selectedCols = valid;
      }
    }
  }

  let rowsCopy = [...dataset.rows];

  const orderMatch = trimmed.match(/order\s+by\s+([a-zA-Z0-9_]+)(?:\s+(asc|desc))?/i);
  if (orderMatch) {
    const col = orderMatch[1];
    const dir = (orderMatch[2] || 'asc').toLowerCase() === 'desc' ? -1 : 1;
    if (allCols.includes(col)) {
      rowsCopy.sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
        return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
      });
    }
  }

  const limitMatch = trimmed.match(/limit\s+(\d+)/i);
  const limit = limitMatch ? Math.min(Math.max(Number(limitMatch[1]), 1), 100) : 25;
  rowsCopy = rowsCopy.slice(0, limit);

  const matrix = rowsCopy.map((r) => selectedCols.map((c) => r[c] ?? null));
  const elapsed = Math.round(performance.now() - start);

  return {
    ok: true,
    durationMs: elapsed,
    data: {
      id: uid('sql'),
      title: `Consulta em ${dataset.name}`,
      datasetId: dataset.id,
      query,
      columns: selectedCols,
      rows: matrix,
      rowCount: matrix.length,
      executionMs: elapsed,
      executedAt: new Date().toISOString(),
      status: 'success',
    },
  };
}

export async function executePythonPreview(
  cell: PythonCell,
  dataset: DatasetRecord
): Promise<ApiResult<Partial<PythonCell>>> {
  const start = performance.now();
  await delay(650);

  if (!cell.code.trim()) {
    return {
      ok: false,
      error: 'A célula Python está vazia.',
      durationMs: Math.round(performance.now() - start),
    };
  }

  const { points, labelCol, primaryCol, secondaryCol } = buildChartFromDataset(dataset);
  const stats = primaryCol ? computeBasicStats(dataset, primaryCol) : null;
  const elapsed = Math.round(performance.now() - start);

  return {
    ok: true,
    durationMs: elapsed,
    data: {
      status: 'completed',
      executionMs: elapsed,
      lastRunAt: new Date().toISOString(),
      stdout: [
        `Base carregada: ${dataset.name} (${dataset.rowCount} linhas × ${dataset.columnCount} colunas)`,
        `Coluna principal detectada: ${primaryCol || 'N/A'}`,
        stats
          ? `Soma: ${formatNumber(Math.round(stats.sum))} | Média: ${formatNumber(Number(stats.avg.toFixed(2)))} | Máx: ${formatNumber(stats.max)}`
          : 'Sem colunas numéricas para agregação.',
        `Nota: execução local de preview concluída. Kernel Python real será acoplado na Etapa 2.`,
      ].join('\n'),
      chartTitle: `${primaryCol || 'Distribuição'} por ${labelCol}`,
      chartData: points.slice(0, 8),
      tableColumns: [labelCol, primaryCol || 'Valor', ...(secondaryCol ? [secondaryCol] : [])],
      tableRows: dataset.rows.slice(0, 5).map((r) => [
        String(r[labelCol] ?? '—'),
        typeof r[primaryCol] === 'number' ? Number(r[primaryCol]) : String(r[primaryCol] ?? '—'),
        ...(secondaryCol
          ? [typeof r[secondaryCol] === 'number' ? Number(r[secondaryCol]) : String(r[secondaryCol] ?? '—')]
          : []),
      ]),
    },
  };
}
