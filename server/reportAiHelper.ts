import { GoogleGenAI } from '@google/genai';

export const REPORT_AI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets para redigir conclusões com IA.'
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

export interface GeneratedExecutiveNarrative {
  executiveSummary: string;
  comparisonsSummary: string;
  trendsSummary: string;
  anomaliesSummary: string;
  keyFindings: string[];
  conclusions: string;
  recommendations: string[];
  confidenceLevel: 'alta' | 'moderada' | 'limitada';
  dataLimitations: string;
}

export async function generateExecutiveNarrative(params: {
  title: string;
  category: string;
  datasetName: string;
  datasetInfo: Record<string, unknown>;
  overview: Record<string, unknown>;
  extraInstructions?: string;
}): Promise<GeneratedExecutiveNarrative> {
  const ai = getClient();

  const interaction = await ai.interactions.create({
    model: REPORT_AI_MODEL,
    input: [
      `TÍTULO DO RELATÓRIO: ${params.title}`,
      `FOCO / CATEGORIA: ${params.category}`,
      `BASE REAL ANALISADA: ${params.datasetName}`,
      `PERFIL DA BASE:\n${JSON.stringify(params.datasetInfo)}`,
      `RESULTADOS REAIS CALCULADOS PELO PYTHON (KPIs, tendências, comparações, anomalias, rankings):\n${JSON.stringify(params.overview)}`,
      params.extraInstructions ? `INSTRUÇÃO ADICIONAL DO GESTOR: ${params.extraInstructions}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    system_instruction: [
      'Você é um Diretor de Analytics / Consultor Executivo redigindo um relatório profissional em português do Brasil para gestores e diretoria.',
      'RIGOR ABSOLUTO COM DADOS REAIS:',
      '1. Use APENAS os números, categorias, regiões, datas e anomalias presentes no JSON fornecido. NUNCA invente números, percentuais ou causas externas não comprovadas.',
      '2. Se a base tiver poucos registros (< 30), valores ausentes relevantes, ou não possuir coluna temporal/região, classifique confidenceLevel como "limitada" (ou "moderada") e explique explicitamente em dataLimitations.',
      '3. NUNCA apresente recomendações como certezas quando os dados não forem suficientes: use linguagem prudente ("os dados sugerem", "recomenda-se validar", "há indício preliminar").',
      '4. Escreva textos claros, objetivos, executivos e sem jargões técnicos desnecessários.',
      '5. Em keyFindings, liste 3 a 5 descobertas concretas com os números reais. Em recommendations, liste 2 a 4 próximos passos práticos condicionados à suficiência dos dados.',
    ].join('\n'),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          comparisonsSummary: { type: 'string' },
          trendsSummary: { type: 'string' },
          anomaliesSummary: { type: 'string' },
          keyFindings: { type: 'array', items: { type: 'string' } },
          conclusions: { type: 'string' },
          recommendations: { type: 'array', items: { type: 'string' } },
          confidenceLevel: { type: 'string', enum: ['alta', 'moderada', 'limitada'] },
          dataLimitations: { type: 'string' },
        },
        required: [
          'executiveSummary',
          'comparisonsSummary',
          'trendsSummary',
          'anomaliesSummary',
          'keyFindings',
          'conclusions',
          'recommendations',
          'confidenceLevel',
          'dataLimitations',
        ],
      },
    } as never,
  });

  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Resposta vazia do Gemini.');
  return JSON.parse(text) as GeneratedExecutiveNarrative;
}
