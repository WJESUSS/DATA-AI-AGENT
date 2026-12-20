import { GoogleGenAI } from '@google/genai';

export const PYTHON_AI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets para gerar código Python com IA.'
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

export interface GeneratedPythonCode {
  title: string;
  code: string;
  explanation: string;
  librariesUsed: string[];
  warning?: string;
}

export async function generatePythonAnalysisCode(params: {
  prompt: string;
  datasetMeta: {
    name: string;
    geminiContext: Record<string, unknown>;
  } | null;
}): Promise<GeneratedPythonCode> {
  const ai = getClient();
  const interaction = await ai.interactions.create({
    model: PYTHON_AI_MODEL,
    input: [
      `SOLICITAÇÃO DO USUÁRIO: ${params.prompt}`,
      params.datasetMeta
        ? `BASE ATIVA (variável 'df' já carregada em memória): ${params.datasetMeta.name}\nMETADADOS REAIS:\n${JSON.stringify(params.datasetMeta.geminiContext)}`
        : 'Nenhuma base carregada (df é um DataFrame vazio).',
    ].join('\n\n'),
    system_instruction: [
      'Você é um cientista de dados especialista em Python (Pandas, NumPy, SciPy e statistics).',
      'Escreva código Python limpo, real e pronto para rodar no sandbox isolado do DATA AI AGENT.',
      'AMBIENTE JÁ INJETADO NO SANDBOX:',
      '- df (pandas DataFrame com os dados reais da base ativa)',
      '- pd, np, scipy, stats (scipy.stats), statistics, math, datetime',
      '- result_table(df_ou_series, title="...") para exibir tabelas formatadas',
      '- result_chart(df_resumido, x="col_x", y="col_y", chart_type="bar|area|pie", title="...") para plotar gráfico real',
      '- result_metric(label, valor) para destacar indicadores KPI',
      'REGRAS OBRIGATÓRIAS DE SEGURANÇA:',
      '1. NUNCA importe os, sys, subprocess, socket, urllib, requests, pathlib, shutil, io, pickle, ctypes, importlib ou open().',
      '2. NUNCA use read_csv, to_csv, read_excel, eval, exec, df.query() ou atributos iniciados por _ ou __.',
      '3. Use APENAS nomes reais de colunas presentes nos metadados fornecidos. Nunca invente colunas.',
      '4. Trate valores nulos (dropna / pd.to_numeric(..., errors="coerce")) antes de cálculos estatísticos ou SciPy.',
      '5. Escreva title e explanation em português do Brasil claro.',
    ].join('\n'),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          code: { type: 'string' },
          explanation: { type: 'string' },
          librariesUsed: { type: 'array', items: { type: 'string' } },
          warning: { type: 'string' },
        },
        required: ['title', 'code', 'explanation', 'librariesUsed'],
      },
    } as never,
  });

  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Resposta vazia do Gemini.');
  return JSON.parse(text) as GeneratedPythonCode;
}
