import crypto from 'node:crypto';
import { DEFAULT_WORKSPACE_ID, MetadataStore } from '../persistence/types.ts';

const NAMESPACE = 'metric_definitions';
const MAX_VERSIONS = 50;
const MAX_NAME = 120;
const MAX_FORMULA = 4000;

export interface MetricValidationSnapshot {
  datasetName: string;
  tableName?: string;
  columns: string[];
  rowCount: number;
  executedAt: string;
}

export interface MetricDefinitionInput {
  name: string;
  description?: string;
  formula: string;
  aliases?: string[];
  timeGranularity?: string;
  defaultFilters?: string;
  sourceDatasetName?: string;
}

export interface MetricDefinitionVersion extends MetricDefinitionInput {
  version: number;
  createdAt: string;
  createdBy: string;
  validation?: MetricValidationSnapshot;
}

export interface MetricDefinitionRecord {
  id: string;
  workspaceId: string;
  name: string;
  aliases: string[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  currentVersion: number;
  versions: MetricDefinitionVersion[];
}

export interface MetricMatch {
  id: string;
  name: string;
  matchedTerm: string;
  formula: string;
  version: number;
  timeGranularity?: string;
  defaultFilters?: string;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeTextList(values: unknown, max: number, maxLen: number): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter((v) => v.length > 0 && v.length <= maxLen)
    .slice(0, max);
}

export function currentMetricVersion(record: MetricDefinitionRecord): MetricDefinitionVersion | null {
  return record.versions.find((v) => v.version === record.currentVersion) ?? record.versions.at(-1) ?? null;
}

export function sanitizeMetricInput(raw: unknown): MetricDefinitionInput {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, MAX_NAME) : '';
  const formula = typeof body.formula === 'string' ? body.formula.trim().slice(0, MAX_FORMULA) : '';
  if (!name) throw new Error('Informe o nome da métrica.');
  if (!formula) throw new Error('Informe a fórmula SQL da métrica.');
  return {
    name,
    formula,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 1000) : undefined,
    aliases: sanitizeTextList(body.aliases, 20, MAX_NAME),
    timeGranularity:
      typeof body.timeGranularity === 'string' ? body.timeGranularity.trim().slice(0, 40) : undefined,
    defaultFilters:
      typeof body.defaultFilters === 'string' ? body.defaultFilters.trim().slice(0, 1000) : undefined,
    sourceDatasetName:
      typeof body.sourceDatasetName === 'string' ? body.sourceDatasetName.trim().slice(0, 200) : undefined,
  };
}

export class MetricStore {
  constructor(
    private readonly store: MetadataStore,
    private readonly workspaceId: string = DEFAULT_WORKSPACE_ID
  ) {}

  async list(includeArchived = false): Promise<MetricDefinitionRecord[]> {
    const records = await this.store.list<MetricDefinitionRecord>(NAMESPACE, this.workspaceId);
    return records
      .map((r) => r.payload)
      .filter((r) => r && r.workspaceId === this.workspaceId && (includeArchived || !r.archived))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<MetricDefinitionRecord | null> {
    const record = await this.store.get<MetricDefinitionRecord>(NAMESPACE, id, this.workspaceId);
    return record?.payload && record.payload.workspaceId === this.workspaceId ? record.payload : null;
  }

  private async ensureUnique(input: MetricDefinitionInput, ignoreId?: string): Promise<void> {
    const existing = await this.list(true);
    const terms = [input.name, ...(input.aliases || [])].map(normalize);
    for (const record of existing) {
      if (record.id === ignoreId) continue;
      const version = currentMetricVersion(record);
      const otherTerms = [record.name, ...(record.aliases || []), ...(version?.aliases || [])].map(normalize);
      if (terms.some((t) => otherTerms.includes(t))) {
        throw new Error(`Já existe uma métrica com o nome/alias "${input.name}" neste workspace.`);
      }
    }
  }

  async create(
    input: MetricDefinitionInput,
    actor: string,
    validation?: MetricValidationSnapshot
  ): Promise<MetricDefinitionRecord> {
    await this.ensureUnique(input);
    const now = new Date().toISOString();
    const record: MetricDefinitionRecord = {
      id: `met_${crypto.randomBytes(8).toString('hex')}`,
      workspaceId: this.workspaceId,
      name: input.name,
      aliases: input.aliases || [],
      archived: false,
      createdAt: now,
      updatedAt: now,
      currentVersion: 1,
      versions: [
        {
          ...input,
          version: 1,
          createdAt: now,
          createdBy: actor,
          validation,
        },
      ],
    };
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }

  async update(
    id: string,
    input: MetricDefinitionInput,
    actor: string,
    validation?: MetricValidationSnapshot
  ): Promise<MetricDefinitionRecord> {
    const record = await this.get(id);
    if (!record) throw new Error('Métrica não encontrada.');
    if (record.archived) throw new Error('Métrica arquivada não pode ser editada; crie uma nova.');
    await this.ensureUnique(input, id);
    const now = new Date().toISOString();
    const version = record.currentVersion + 1;
    record.versions = [
      ...record.versions,
      { ...input, version, createdAt: now, createdBy: actor, validation },
    ].slice(-MAX_VERSIONS);
    record.currentVersion = version;
    record.name = input.name;
    record.aliases = input.aliases || [];
    record.updatedAt = now;
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }

  async archive(id: string): Promise<MetricDefinitionRecord> {
    const record = await this.get(id);
    if (!record) throw new Error('Métrica não encontrada.');
    record.archived = true;
    record.updatedAt = new Date().toISOString();
    await this.store.set(NAMESPACE, record.id, record, this.workspaceId);
    return record;
  }

  /**
   * Métricas citadas no texto (nome ou alias, respeitando limites de palavra),
   * ordenadas pelo termo mais longo para evitar casamentos parciais.
   */
  async matches(text: string): Promise<MetricMatch[]> {
    const normalizedText = normalize(text);
    if (!normalizedText) return [];
    const records = await this.list(false);
    const found: MetricMatch[] = [];
    for (const record of records) {
      const version = currentMetricVersion(record);
      if (!version) continue;
      const terms = [record.name, ...(record.aliases || []), ...(version.aliases || [])];
      let matchedTerm: string | null = null;
      for (const term of terms) {
        const normalizedTerm = normalize(term);
        if (normalizedTerm.length < 2) continue;
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(normalizedTerm)}(?![\\p{L}\\p{N}])`, 'u');
        if (re.test(normalizedText)) {
          matchedTerm = term;
          break;
        }
      }
      if (matchedTerm) {
        found.push({
          id: record.id,
          name: record.name,
          matchedTerm,
          formula: version.formula,
          version: version.version,
          timeGranularity: version.timeGranularity,
          defaultFilters: version.defaultFilters,
        });
      }
    }
    return found.sort((a, b) => b.matchedTerm.length - a.matchedTerm.length);
  }
}
