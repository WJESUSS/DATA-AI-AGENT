import crypto from 'node:crypto';
import { DEFAULT_WORKSPACE_ID, MetadataStore } from '../persistence/types.ts';

const NAMESPACE = 'sql_corrections';
const MAX_STORED = 200;
const MIN_SIMILARITY = 0.15;
const MAX_QUESTION = 2000;
const MAX_SQL = 4000;
const MAX_NOTES = 1000;

export type CorrectionStatus = 'pending' | 'approved' | 'rejected';

export interface CorrectionValidation {
  datasetName: string;
  columns: string[];
  rowCount: number;
  executedAt: string;
}

export interface SqlCorrectionExample {
  id: string;
  workspaceId: string;
  question: string;
  correctedSql: string;
  schemaColumns: string[];
  datasetName?: string;
  notes?: string;
  status: CorrectionStatus;
  createdBy: string;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  sourceChatId?: string;
  sourceMessageId?: string;
  sourceTraceId?: string;
  validation?: CorrectionValidation;
}

export interface CorrectionMatch {
  id: string;
  question: string;
  correctedSql: string;
  score: number;
  schemaColumns: string[];
}

export interface CorrectionInput {
  question: string;
  correctedSql: string;
  schemaColumns?: string[];
  datasetName?: string;
  notes?: string;
  sourceChatId?: string;
  sourceMessageId?: string;
  sourceTraceId?: string;
}

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'por', 'para', 'com', 'sem', 'que', 'qual', 'quais', 'quanto', 'quantos', 'quanta', 'quantas',
  'e', 'ou', 'um', 'uma', 'uns', 'umas', 'foi', 'foram', 'ser', 'sao', 'seja', 'como', 'onde',
  'quando', 'mostre', 'mostrar', 'exiba', 'exibir', 'lista', 'listar', 'me', 'minha', 'meu',
  'favor', 'sobre', 'total', 'dados', 'the', 'of', 'and', 'por', 'cada', 'entre', 'mais',
]);

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokenize(value: string): string[] {
  return normalizeText(value)
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function termFrequencyVector(tokens: string[], idf: (term: string) => number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const out = new Map<string, number>();
  const len = tokens.length || 1;
  for (const [term, count] of counts) out.set(term, (count / len) * idf(term));
  return out;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [term, value] of a) {
    dot += value * (b.get(term) ?? 0);
    normA += value * value;
  }
  for (const value of b.values()) normB += value * value;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function questionSimilarities(query: string, documents: string[]): number[] {
  if (documents.length === 0) return [];
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return documents.map(() => 0);
  const docTokens = documents.map(tokenize);
  const vocabulary = new Set<string>([...queryTokens, ...docTokens.flat()]);
  const total = documents.length + 1;
  const documentFrequency = new Map<string, number>();
  for (const term of vocabulary) {
    let count = queryTokens.includes(term) ? 1 : 0;
    for (const tokens of docTokens) if (tokens.includes(term)) count++;
    documentFrequency.set(term, count);
  }
  const idf = (term: string) => Math.log((1 + total) / (1 + (documentFrequency.get(term) ?? 0))) + 1;
  const queryVector = termFrequencyVector(queryTokens, idf);
  return docTokens.map((tokens) => cosine(queryVector, termFrequencyVector(tokens, idf)));
}

export function sanitizeCorrectionInput(raw: unknown): CorrectionInput {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, MAX_QUESTION) : '';
  const correctedSql = typeof body.correctedSql === 'string' ? body.correctedSql.trim().slice(0, MAX_SQL) : '';
  if (!question) throw new Error('Informe a pergunta original da correção.');
  if (!correctedSql) throw new Error('Informe o SQL corrigido.');
  return {
    question,
    correctedSql,
    schemaColumns: Array.isArray(body.schemaColumns)
      ? body.schemaColumns.filter((c): c is string => typeof c === 'string').map((c) => c.slice(0, 120)).slice(0, 200)
      : [],
    datasetName: typeof body.datasetName === 'string' ? body.datasetName.trim().slice(0, 200) : undefined,
    notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, MAX_NOTES) : undefined,
    sourceChatId: typeof body.sourceChatId === 'string' ? body.sourceChatId.slice(0, 120) : undefined,
    sourceMessageId: typeof body.sourceMessageId === 'string' ? body.sourceMessageId.slice(0, 120) : undefined,
    sourceTraceId: typeof body.sourceTraceId === 'string' ? body.sourceTraceId.slice(0, 120) : undefined,
  };
}

export class CorrectionMemory {
  constructor(
    private readonly store: MetadataStore,
    private readonly workspaceId: string = DEFAULT_WORKSPACE_ID
  ) {}

  async list(status?: CorrectionStatus): Promise<SqlCorrectionExample[]> {
    const records = await this.store.list<SqlCorrectionExample>(NAMESPACE, this.workspaceId);
    return records
      .map((r) => r.payload)
      .filter((c) => c && c.workspaceId === this.workspaceId && (!status || c.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async get(id: string): Promise<SqlCorrectionExample | null> {
    const record = await this.store.get<SqlCorrectionExample>(NAMESPACE, id, this.workspaceId);
    return record?.payload && record.payload.workspaceId === this.workspaceId ? record.payload : null;
  }

  async submit(
    input: CorrectionInput,
    actor: string,
    validation?: CorrectionValidation
  ): Promise<SqlCorrectionExample> {
    const existing = await this.list();
    const duplicate = existing.find(
      (c) =>
        c.status !== 'rejected' &&
        c.question.trim().toLowerCase() === input.question.trim().toLowerCase() &&
        c.correctedSql.trim() === input.correctedSql.trim()
    );
    if (duplicate) return duplicate;

    const example: SqlCorrectionExample = {
      id: `cor_${crypto.randomBytes(8).toString('hex')}`,
      workspaceId: this.workspaceId,
      question: input.question,
      correctedSql: input.correctedSql,
      schemaColumns: input.schemaColumns || [],
      datasetName: input.datasetName,
      notes: input.notes,
      status: 'pending',
      createdBy: actor,
      createdAt: new Date().toISOString(),
      sourceChatId: input.sourceChatId,
      sourceMessageId: input.sourceMessageId,
      sourceTraceId: input.sourceTraceId,
      validation,
    };
    await this.store.set(NAMESPACE, example.id, example, this.workspaceId);

    const all = await this.list();
    if (all.length > MAX_STORED) {
      const oldestReviewed = all
        .filter((c) => c.status === 'rejected')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, all.length - MAX_STORED);
      for (const stale of oldestReviewed) {
        await this.store.delete(NAMESPACE, stale.id, this.workspaceId);
      }
    }
    return example;
  }

  async review(
    id: string,
    decision: 'approved' | 'rejected',
    actor: string,
    note?: string
  ): Promise<SqlCorrectionExample> {
    const example = await this.get(id);
    if (!example) throw new Error('Correção não encontrada.');
    if (example.status === decision) return example;
    example.status = decision;
    example.reviewedBy = actor;
    example.reviewedAt = new Date().toISOString();
    example.reviewNote = note?.slice(0, MAX_NOTES);
    await this.store.set(NAMESPACE, example.id, example, this.workspaceId);
    return example;
  }

  async findSimilar(question: string, limit = 3): Promise<CorrectionMatch[]> {
    const approved = await this.list('approved');
    if (approved.length === 0) return [];
    const scores = questionSimilarities(question, approved.map((c) => c.question));
    return approved
      .map((c, i) => ({
        id: c.id,
        question: c.question,
        correctedSql: c.correctedSql,
        score: Math.round(scores[i] * 1000) / 1000,
        schemaColumns: c.schemaColumns,
      }))
      .filter((m) => m.score >= MIN_SIMILARITY)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async exportApproved(): Promise<{
    question: string;
    correctedSql: string;
    schemaColumns: string[];
    datasetName?: string;
    validated: boolean;
  }[]> {
    const approved = await this.list('approved');
    return approved.map((c) => ({
      question: c.question,
      correctedSql: c.correctedSql,
      schemaColumns: c.schemaColumns,
      datasetName: c.datasetName,
      validated: Boolean(c.validation),
    }));
  }
}
