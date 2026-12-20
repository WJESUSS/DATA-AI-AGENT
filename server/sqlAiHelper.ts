import { GoogleGenAI } from '@google/genai';

export const SQL_AI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets para usar geração e explicação de SQL com IA.'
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

async function callJson<T>(systemInstruction: string, prompt: string, schema: Record<string, unknown>): Promise<T> {
  const ai = getClient();
  const interaction = await ai.interactions.create({
    model: SQL_AI_MODEL,
    input: prompt,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    } as never,
  });
  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Resposta vazia do Gemini.');
  return JSON.parse(text) as T;
}

export interface GeneratedSqlResult {
  sql: string;
  explanation: string;
  tablesUsed: string[];
  paramsSuggested: { name: string; description: string; example: string }[];
  warning?: string;
}

export interface ExplainedSqlResult {
  summary: string;
  steps: string[];
  tablesAndRelations: string[];
  performanceTips: string[];
  securityNotes: string[];
}

export async function generateSqlWithAi(params: {
  question: string;
  dialect: string;
  authorizedSchema: Record<string, unknown>;
  maxRows: number;
}): Promise<GeneratedSqlResult> {
  const dialectLabel = params.dialect === 'sqlite' ? 'SQLite (SQLAlchemy)' : 'PostgreSQL / Supabase';
  return callJson<GeneratedSqlResult>(
    [
      `Você é um especialista em SQL (${dialectLabel}).`,
      'Gere APENAS UMA consulta SELECT (ou WITH ... SELECT) válida, segura e pronta para execução.',
      'REGRAS OBRIGATÓRIAS:',
      '1. Utilize EXCLUSIVAMENTE as tabelas e colunas listadas no schema autorizado fornecido. NUNCA invente tabelas ou colunas.',
      '2. Utilize os relacionamentos (foreign keys) reais quando precisar fazer JOIN.',
      '3. Sempre adicione LIMIT (máximo ' + params.maxRows + ') quando a consulta listar registros.',
      '4. Quando o usuário filtrar por um valor variável (ex.: data, status, cliente, categoria), prefira parâmetros nomeados no formato :nome_param para proteção contra SQL Injection.',
      '5. Nunca gere DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE ou múltiplos statements.',
      '6. Se o schema autorizado não possuir colunas suficientes para responder à pergunta, retorne sql="" e explique claramente em warning.',
      '7. Escreva explanation e warning em português do Brasil claro e objetivo.',
    ].join('\n'),
    [
      `DIALETO: ${dialectLabel}`,
      `PERGUNTA DO USUÁRIO: ${params.question}`,
      `SCHEMA AUTORIZADO (SOMENTE TABELAS PERMITIDAS):\n${JSON.stringify(params.authorizedSchema)}`,
    ].join('\n\n'),
    {
      type: 'object',
      properties: {
        sql: { type: 'string' },
        explanation: { type: 'string' },
        tablesUsed: { type: 'array', items: { type: 'string' } },
        paramsSuggested: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              example: { type: 'string' },
            },
            required: ['name', 'description', 'example'],
          },
        },
        warning: { type: 'string' },
      },
      required: ['sql', 'explanation', 'tablesUsed', 'paramsSuggested'],
    }
  );
}

export async function explainSqlWithAi(params: {
  sql: string;
  dialect: string;
  authorizedSchema?: Record<string, unknown>;
  validationWarnings?: string[];
}): Promise<ExplainedSqlResult> {
  return callJson<ExplainedSqlResult>(
    [
      'Você é um engenheiro de dados sênior explicando consultas SQL em português do Brasil claro.',
      'Explique com precisão técnica, sem inventar tabelas ou colunas ausentes.',
      'Aponte possíveis gargalos de performance (ex.: SELECT *, ausência de LIMIT, filtros sem índice) e observações de segurança (uso de parâmetros nomeados, somente leitura).',
    ].join('\n'),
    [
      `DIALETO: ${params.dialect}`,
      `CONSULTA SQL:\n${params.sql}`,
      params.validationWarnings?.length ? `AVISOS DO VALIDADOR: ${params.validationWarnings.join(' | ')}` : '',
      params.authorizedSchema ? `SCHEMA AUTORIZADO:\n${JSON.stringify(params.authorizedSchema)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        steps: { type: 'array', items: { type: 'string' } },
        tablesAndRelations: { type: 'array', items: { type: 'string' } },
        performanceTips: { type: 'array', items: { type: 'string' } },
        securityNotes: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'steps', 'tablesAndRelations', 'performanceTips', 'securityNotes'],
    }
  );
}
