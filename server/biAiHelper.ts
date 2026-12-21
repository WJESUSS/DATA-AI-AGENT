import { GoogleGenAI } from '@google/genai';

export const BI_AI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets para escolher gráficos com IA.'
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

export interface AiChartRecommendation {
  title: string;
  chartType: 'bar' | 'line' | 'pie' | 'scatter' | 'histogram' | 'area' | 'heatmap' | 'comparison';
  xCol?: string;
  yCol?: string;
  seriesCol?: string;
  agg: 'sum' | 'mean' | 'median' | 'max' | 'min' | 'count';
  limit: number;
  rationale: string;
  warning?: string;
}

export async function recommendChartWithAi(params: {
  question: string;
  datasetName: string;
  schema: {
    allColumns: string[];
    numericColumns: string[];
    dateColumns: string[];
    categoricalColumns: string[];
  };
  geminiContext: Record<string, unknown>;
}): Promise<AiChartRecommendation> {
  const ai = getClient();

  const interaction = await ai.interactions.create({
    model: BI_AI_MODEL,
    input: [
      `PERGUNTA DO USUÁRIO: ${params.question}`,
      `BASE REAL: ${params.datasetName}`,
      `COLUNAS POR TIPO:\n${JSON.stringify(params.schema)}`,
      `METADADOS DA BASE:\n${JSON.stringify(params.geminiContext)}`,
    ].join('\n\n'),
    system_instruction: [
      'Você é um especialista em Business Intelligence e Visualização de Dados.',
      'Escolha o MELHOR tipo de gráfico e as colunas REAIS da base para responder à pergunta do usuário.',
      'TIPOS PERMITIDOS:',
      '- "bar": rankings, totais ou médias por categoria.',
      '- "line": evolução temporal contínua ou tendências ao longo de datas.',
      '- "area": volume acumulado ou tendência temporal enfatizando magnitude.',
      '- "pie": participação proporcional com até 6-8 categorias.',
      '- "scatter": relação/correlação entre duas colunas numéricas distintas (defina xCol e yCol numéricas).',
      '- "histogram": distribuição de frequência de uma única coluna numérica (defina yCol numérica).',
      '- "heatmap": matriz de intensidade entre 2 dimensões categóricas (xCol, seriesCol, opcional yCol) OU correlação de Pearson (defina xCol="__corr__").',
      '- "comparison": comparação lado a lado entre uma dimensão principal (xCol) e uma série de comparação (seriesCol) medindo yCol.',
      'REGRAS ESTRITAS:',
      '1. Use APENAS nomes exatos de colunas existentes em allColumns (ou "__period__" para eixo temporal agrupado, ou "__corr__" para matriz de correlação).',
      '2. Nunca invente colunas, números ou conclusões.',
      '3. Se a pergunta pedir algo sem coluna correspondente na base, escolha o gráfico real mais próximo disponível e explique a limitação no campo "warning".',
      '4. Escreva "title", "rationale" (explicando por que este gráfico é ideal para a pergunta e tipo de dado) e "warning" em português do Brasil claro.',
    ].join('\n'),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          chartType: {
            type: 'string',
            enum: ['bar', 'line', 'pie', 'scatter', 'histogram', 'area', 'heatmap', 'comparison'],
          },
          xCol: { type: 'string' },
          yCol: { type: 'string' },
          seriesCol: { type: 'string' },
          agg: {
            type: 'string',
            enum: ['sum', 'mean', 'median', 'max', 'min', 'count'],
          },
          limit: { type: 'integer' },
          rationale: { type: 'string' },
          warning: { type: 'string' },
        },
        required: ['title', 'chartType', 'agg', 'limit', 'rationale'],
      },
    } as never,
  });

  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Resposta vazia do Gemini.');
  return JSON.parse(text) as AiChartRecommendation;
}
