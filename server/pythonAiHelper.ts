import { generateJsonWithAI } from './ai/service/aiService.ts';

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
  const result = await generateJsonWithAI<GeneratedPythonCode>({
    agentRole: 'python_agent',
    task: 'generate_python',
    category: 'python_generation',
    systemInstruction: [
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
    prompt: [
      `SOLICITAÇÃO DO USUÁRIO: ${params.prompt}`,
      params.datasetMeta
        ? `BASE ATIVA (variável 'df' já carregada em memória): ${params.datasetMeta.name}\nMETADADOS REAIS:\n${JSON.stringify(params.datasetMeta.geminiContext)}`
        : 'Nenhuma base carregada (df é um DataFrame vazio).',
    ].join('\n\n'),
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
  });
  return result.data;
}
