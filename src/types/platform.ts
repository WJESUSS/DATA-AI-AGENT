export type NavRoute =
  | 'overview'
  | 'analysis'
  | 'import'
  | 'explorer'
  | 'database'
  | 'chat'
  | 'process'
  | 'sql'
  | 'python'
  | 'dashboards'
  | 'reports'
  | 'multi_ai'
  | 'history'
  | 'ai_center'
  | 'ai_config'
  | 'settings';

export type ColumnType = 'string' | 'number' | 'date' | 'boolean' | 'integer' | 'float' | 'datetime';

export interface ColumnInconsistency {
  code: string;
  severity: 'low' | 'medium' | 'high';
  count: number;
  message: string;
}

export interface DatasetColumn {
  name: string;
  type: ColumnType;
  rawDtype?: string;
  nullCount: number;
  nullPercent?: number;
  uniqueCount: number;
  duplicateValueCount?: number;
  sampleValues: string[];
  inconsistencies?: ColumnInconsistency[];
}

export interface NumericColumnStats {
  column: string;
  count: number;
  missing: number;
  mean: number | null;
  std: number | null;
  min: number | null;
  q25: number | null;
  median: number | null;
  q75: number | null;
  max: number | null;
  sum: number | null;
  skew: number | null;
  outliers: number;
}

export interface CategoricalColumnStats {
  column: string;
  count: number;
  missing: number;
  unique: number;
  topValue: string | null;
  topCount: number;
  topValues: { value: string; count: number; percent: number }[];
}

export interface GeminiDatasetContext {
  rowCount: number;
  columnCount: number;
  qualityScore: number;
  duplicateRowCount: number;
  totalNullCount: number;
  schema: {
    name: string;
    type: string;
    nullPercent: number;
    uniqueCount: number;
    sampleValues: string[];
  }[];
  numericStats: NumericColumnStats[];
  sampleRows: Record<string, string | number | boolean | null>[];
}

export interface BackendDatasetProfile {
  rowCount: number;
  columnCount: number;
  totalCells: number;
  totalNullCount: number;
  nullPercent: number;
  duplicateRowCount: number;
  duplicatePercent: number;
  inconsistencyCount: number;
  qualityScore: number;
  qualityBreakdown: {
    completeness: number;
    uniqueness: number;
    consistency: number;
  };
  encoding?: string;
  delimiter?: string | null;
  sheetNames?: string[];
  activeSheet?: string | null;
  columns: DatasetColumn[];
  numericStats: NumericColumnStats[];
  categoricalStats: CategoricalColumnStats[];
  rows: Record<string, string | number | boolean | null>[];
  duplicatePreviewRows: Record<string, string | number | boolean | null>[];
  geminiContext: GeminiDatasetContext;
}

export interface TreatmentHistoryEntry {
  id: string;
  appliedAt: string;
  changes: TransformChangeItem[];
  warnings: string[];
  beforeRows: number;
  afterRows: number;
}

export interface BackendDatasetRecord {
  id: string;
  sessionId: string;
  name: string;
  originalFileName: string;
  description: string;
  sourceType: 'csv' | 'xlsx' | 'xls';
  sizeBytes: number;
  sizeLabel: string;
  uploadedAt: string;
  updatedAt: string;
  treatmentHistory: TreatmentHistoryEntry[];
  profile: BackendDatasetProfile;
}

export type MissingAction =
  | 'keep'
  | 'drop_rows'
  | 'mean'
  | 'median'
  | 'mode'
  | 'zero'
  | 'empty'
  | 'constant';

export type CastTargetType = '' | 'string' | 'integer' | 'float' | 'datetime' | 'boolean';

export interface CleaningPlan {
  removeDuplicates: boolean;
  duplicateKeep: 'first' | 'last';
  duplicateSubset?: string[];
  trimStrings: boolean;
  missingStrategies: Record<string, { action: MissingAction; value?: string }>;
  typeCasts: Record<string, Exclude<CastTargetType, ''>>;
}

export interface TransformChangeItem {
  column: string;
  action: string;
  affectedCount: number;
  detail: string;
}

export interface TransformSummary {
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  totalNullCount: number;
  qualityScore: number;
}

export interface TransformColumnDiff {
  name: string;
  beforeType: string;
  afterType: string;
  beforeNulls: number;
  afterNulls: number;
  changed: boolean;
}

export interface TransformPreviewResult {
  ok: boolean;
  before: TransformSummary;
  after: TransformSummary;
  changes: TransformChangeItem[];
  warnings: string[];
  columnDiff: TransformColumnDiff[];
  previewRows: Record<string, string | number | boolean | null>[];
  dataset?: BackendDatasetRecord;
}

export type DataSourceType = 'csv' | 'json' | 'postgresql' | 'bigquery' | 'api' | 'xlsx' | 'xls';

export interface DatasetRecord {
  id: string;
  name: string;
  description: string;
  sourceType: DataSourceType;
  rowCount: number;
  columnCount: number;
  sizeLabel: string;
  updatedAt: string;
  status: 'ready' | 'syncing' | 'error';
  schemaName: string;
  columns: DatasetColumn[];
  rows: Record<string, string | number | boolean | null>[];
  isUploaded?: boolean;
  isBackendStored?: boolean;
  qualityScore?: number;
}

export interface ChartPoint {
  label: string;
  primary: number;
  secondary?: number;
  tertiary?: number;
}

export interface AnalysisIndicator {
  label: string;
  value: string;
  delta?: string;
  direction?: 'up' | 'down' | 'neutral';
}

export interface AnalysisRun {
  id: string;
  title: string;
  prompt: string;
  datasetId: string;
  datasetName: string;
  mode: 'ia' | 'sql' | 'python';
  summary: string;
  findings: string[];
  indicators: AnalysisIndicator[];
  chartTitle: string;
  chartType: 'area' | 'bar' | 'pie';
  chartSeriesLabels: { primary: string; secondary?: string };
  chartData: ChartPoint[];
  codeSnippet?: { language: 'sql' | 'python'; code: string };
  createdAt: string;
  durationMs: number;
  status: 'completed' | 'failed';
  errorMessage?: string;
  provider?: string;
  model?: string;
}

export interface ChatAttachment {
  type: 'code' | 'chart' | 'table' | 'metrics';
  title?: string;
  language?: 'sql' | 'python';
  code?: string;
  chartType?: 'bar' | 'area' | 'pie';
  chartData?: ChartPoint[];
  seriesLabels?: { primary: string; secondary?: string };
  columns?: string[];
  rows?: (string | number)[][];
  metrics?: AnalysisIndicator[];
}

export interface ToolTraceItem {
  tool: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  datasetId?: string;
  datasetName?: string;
  attachments?: ChatAttachment[];
  toolTrace?: ToolTraceItem[];
  traceId?: string;
  agentsUsed?: string[];
  provider?: string;
  model?: string;
  durationMs?: number;
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  datasetId?: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface SqlExecutionRecord {
  id: string;
  title: string;
  datasetId: string;
  query: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  executionMs: number;
  executedAt: string;
  status: 'success' | 'error';
  errorMessage?: string;
}

export interface PythonCell {
  id: string;
  title: string;
  code: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  stdout?: string;
  errorMessage?: string;
  executionMs?: number;
  chartData?: ChartPoint[];
  chartTitle?: string;
  tableColumns?: string[];
  tableRows?: (string | number)[][];
  lastRunAt?: string;
}

export interface DashboardItem {
  id: string;
  title: string;
  category: 'Executivo' | 'Vendas' | 'Retenção' | 'Operações';
  description: string;
  datasetName: string;
  widgetsCount: number;
  updatedAt: string;
  primaryChartType: 'area' | 'bar' | 'pie';
  kpis: AnalysisIndicator[];
  series: ChartPoint[];
  seriesLabels: { primary: string; secondary?: string };
}

export interface ReportItem {
  id: string;
  title: string;
  category: string;
  datasetName: string;
  author: string;
  createdAt: string;
  format: 'PDF / Executivo' | 'CSV / Dados' | 'Markdown / Técnico';
  status: 'ready' | 'draft';
  executiveSummary: string;
  highlights: string[];
  recommendations: string[];
  metrics: AnalysisIndicator[];
}

export interface ActivityItem {
  id: string;
  type: 'analysis' | 'import' | 'sql' | 'python' | 'report' | 'chat';
  title: string;
  description: string;
  timestamp: string;
  route: NavRoute;
}

export interface DatabaseConnection {
  id: string;
  name: string;
  engine: 'PostgreSQL' | 'BigQuery' | 'MySQL' | 'Snowflake';
  host: string;
  database: string;
  status: 'configured' | 'pending';
  lastChecked: string;
}

export type ThemeMode = 'dark' | 'light';

export interface WorkspaceSettings {
  userName: string;
  userEmail: string;
  userRole: string;
  userAvatarUrl?: string;
  organization: string;
  avatarUrl?: string;
  heroImageUrl?: string;
  locale: 'pt-BR' | 'en-US';
  theme?: ThemeMode;
  autoSaveHistory: boolean;
  defaultChartType: 'area' | 'bar';
  compactTables: boolean;
  apiMode: 'local' | 'backend';
  backendBaseUrl: string;
  pythonKernelUrl: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  durationMs: number;
}

/* ---------- Arquitetura Multiagente ---------- */
export type AgentRoleId =
  | 'orchestrator'
  | 'sql_agent'
  | 'python_agent'
  | 'viz_agent'
  | 'analyst_agent';

export type StepStatus = 'completed' | 'retried' | 'skipped' | 'failed';

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  agent: AgentRoleId;
  message: string;
}

export interface AgentStepRecord {
  id: string;
  agent: AgentRoleId;
  agentName: string;
  title: string;
  status: StepStatus;
  durationMs: number;
  toolsUsed: string[];
  summary: string;
  inputPreview?: unknown;
  outputPreview?: unknown;
  error?: string;
}

export interface ExecutionPlan {
  intent: string;
  rationale: string;
  requiresSql: boolean;
  sqlGoal?: string;
  requiresPython: boolean;
  pythonTool?: string;
  pythonGoal?: string;
  pythonArgs?: Record<string, unknown>;
  requiresVisualization: boolean;
  vizGoal?: string;
  preferredChartType?: 'bar' | 'area' | 'pie';
  missingDataWarning?: string;
}

export interface SqlAgentOutput {
  sql: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  truncated?: boolean;
  executionMs: number;
  attempts: number;
  error?: string;
}

export interface PythonAgentOutput {
  tool: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  durationMs: number;
  error?: string;
}

export interface ChartSpec {
  title: string;
  chartType: 'bar' | 'area' | 'pie';
  primaryLabel: string;
  data: { label: string; primary: number }[];
}

export interface TableSpec {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}

export interface MetricCard {
  label: string;
  value: string;
}

export interface AnalystVerification {
  approved: boolean;
  needsRetry: boolean;
  retryTarget?: 'sql' | 'python' | 'none';
  retryReason?: string;
  retryGuidance?: string;
  issuesFound: string[];
  finalAnswer: string;
  metrics: MetricCard[];
}

export interface AnalysisTrace {
  id: string;
  question: string;
  datasetId?: string;
  datasetName?: string;
  createdAt: string;
  status: 'completed' | 'partial' | 'failed';
  retryCount: number;
  totalDurationMs: number;
  provider?: string;
  model: string;
  plan?: ExecutionPlan;
  steps: AgentStepRecord[];
  logs: AgentLogEntry[];
  sqlResult?: SqlAgentOutput;
  pythonResult?: PythonAgentOutput;
  chart?: ChartSpec;
  table?: TableSpec;
  metrics: MetricCard[];
  analyst?: AnalystVerification;
  finalAnswer: string;
  error?: string;
}

/* ---------- Módulo Banco de Dados & SQL (PostgreSQL / Supabase / SQLAlchemy) ---------- */
export type DbEngineType = 'postgresql' | 'supabase';
export type DbPermissionRole = 'viewer' | 'analyst' | 'admin';
export type DbSslMode = 'require' | 'verify-ca' | 'verify-full' | 'prefer' | 'disable';

export interface DbConnectionPermissions {
  role: DbPermissionRole;
  allowOnlySelect: boolean;
  maxRows: number;
  timeoutSec: number;
  allowAiAccess: boolean;
}

export interface PublicDbConnection {
  id: string;
  name: string;
  engine: DbEngineType;
  host: string;
  port: number;
  database: string;
  schema: string;
  sslMode: DbSslMode;
  hasCredentials: boolean;
  status: 'connected' | 'error' | 'pending';
  serverVersion?: string;
  tableCount?: number;
  lastChecked?: string;
  lastError?: string;
  allowedTables: string[];
  permissions: DbConnectionPermissions;
  createdAt: string;
  updatedAt: string;
}

export interface SchemaColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  primaryKey: boolean;
  foreignKey: boolean;
}

export interface SchemaIndexInfo {
  name: string;
  columns: string[];
  unique: boolean;
}

export interface SchemaTableInfo {
  name: string;
  schema: string;
  type: 'table' | 'view';
  authorized: boolean;
  columnCount: number;
  columns: SchemaColumnInfo[];
  primaryKeys: string[];
  indexes: SchemaIndexInfo[];
}

export interface SchemaRelationshipInfo {
  name: string;
  fromTable: string;
  fromColumns: string[];
  toTable: string;
  toSchema?: string;
  toColumns: string[];
}

export interface DatabaseSchemaInfo {
  dialect: string;
  schema: string;
  tableCount: number;
  tables: SchemaTableInfo[];
  relationships: SchemaRelationshipInfo[];
}

export interface SqlValidationResult {
  valid: boolean;
  sql?: string;
  errors: string[];
  warnings: string[];
  params: string[];
  tables: string[];
}

export interface SqlHistoryRecord {
  id: string;
  title: string;
  sourceType: 'external' | 'dataset';
  sourceId: string;
  sourceName: string;
  dialect: string;
  query: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  truncated?: boolean;
  executionMs: number;
  executedAt: string;
  status: 'success' | 'error';
  errorMessage?: string;
  paramsUsed?: string[];
  aiExplanation?: string;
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

export interface ActiveSqlSource {
  sourceType: 'external' | 'dataset';
  sourceId: string;
  initialQuery?: string;
}

/* ---------- Laboratório Python (Sandbox isolado) ---------- */
export interface PythonLabTable {
  title: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount?: number;
  truncated?: boolean;
}

export interface PythonLabChart {
  title: string;
  chartType: 'bar' | 'area' | 'pie';
  primaryLabel: string;
  data: { label: string; primary: number }[];
}

export interface PythonLabMetric {
  label: string;
  value: string;
}

export interface PythonLabRunRecord {
  id: string;
  title: string;
  datasetId?: string;
  datasetName?: string;
  code: string;
  aiGenerated?: boolean;
  aiExplanation?: string;
  status: 'completed' | 'error' | 'blocked';
  stdout: string;
  error?: string;
  securityViolations?: string[];
  tables: PythonLabTable[];
  charts: PythonLabChart[];
  metrics: PythonLabMetric[];
  executionMs: number;
  executedAt: string;
  limits?: {
    timeoutSec: number;
    maxMemoryMb: number;
    networkDisabled: boolean;
    diskWriteDisabled: boolean;
  };
  versions?: {
    pandas: string;
    numpy: string;
    scipy: string;
  };
}

export interface GeneratedPythonCode {
  title: string;
  code: string;
  explanation: string;
  librariesUsed: string[];
  warning?: string;
}

/* ---------- Módulo BI — Dashboard Inteligente ---------- */
export type BiChartType =
  | 'bar'
  | 'line'
  | 'pie'
  | 'scatter'
  | 'histogram'
  | 'area'
  | 'heatmap'
  | 'comparison';

export type BiAggType = 'sum' | 'mean' | 'median' | 'max' | 'min' | 'count';

export interface BiScatterPoint {
  x: number;
  y: number;
  label?: string;
}

export interface BiHeatmapCell {
  row: number;
  col: number;
  rowLabel: string;
  colLabel: string;
  value: number;
}

export interface BiHeatmapData {
  rows: string[];
  cols: string[];
  cells: BiHeatmapCell[];
  min: number;
  max: number;
  metricLabel: string;
  isCorrelation?: boolean;
}

export interface BiChartDatum {
  label: string;
  primary: number;
  secondary?: number;
  binStart?: number;
  binEnd?: number;
  [key: string]: string | number | undefined;
}

export interface BiChartPayload {
  title: string;
  chartType: BiChartType;
  primaryLabel: string;
  data?: BiChartDatum[];
  seriesKeys?: string[];
  scatterData?: BiScatterPoint[];
  xLabel?: string;
  yLabel?: string;
  correlation?: number | null;
  heatmap?: BiHeatmapData;
  filteredRows?: number;
}

export interface BiColumnSchema {
  allColumns: string[];
  numericColumns: string[];
  dateColumns: string[];
  categoricalColumns: string[];
  suggestedMetric: string | null;
  suggestedDate: string | null;
  suggestedCategory: string | null;
  suggestedRegion: string | null;
}

export interface BiConfig {
  metricCol?: string | null;
  dateCol?: string | null;
  categoryCol?: string | null;
  regionCol?: string | null;
  compareMode?: 'category' | 'region' | 'period';
}

export interface BiFilters {
  periodFrom?: string;
  periodTo?: string;
  categories?: string[];
  regions?: string[];
  dateCol?: string | null;
  categoryCol?: string | null;
  regionCol?: string | null;
}

export interface BiAnomalySample {
  rowIndex: number | string;
  label: string;
  date: string | null;
  value: number;
  zScore: number;
  direction: 'acima' | 'abaixo';
}

export interface BiAnomaliesInfo {
  available: boolean;
  column?: string;
  iqrCount: number;
  zScoreCount: number;
  bounds: [number | null, number | null] | null;
  median?: number | null;
  mean?: number | null;
  std?: number | null;
  samples: BiAnomalySample[];
}

export interface BiOverviewResponse {
  schema: BiColumnSchema;
  activeConfig: {
    metricCol: string | null;
    dateCol: string | null;
    categoryCol: string | null;
    regionCol: string | null;
    compareMode: string;
  };
  filterOptions: {
    periods: string[];
    categories: string[];
    regions: string[];
  };
  kpis: {
    totalRows: number;
    filteredRows: number;
    isRevenueMetric: boolean;
    metricColumn: string | null;
    metricSum: number | null;
    metricAvg: number | null;
    metricMedian: number | null;
    metricMin: number | null;
    metricMax: number | null;
    topPerformer: {
      dimension: string | null;
      name: string;
      value: number;
      sharePct: number | null;
    } | null;
    trend: {
      available: boolean;
      direction?: 'crescimento' | 'queda' | 'estabilidade';
      growthPct?: number | null;
      slope?: number | null;
      rValue?: number | null;
      peakPeriod?: { label: string; primary: number };
      lowestPeriod?: { label: string; primary: number };
      periodsCount?: number;
    };
    anomaliesCount: number;
    zScoreAnomaliesCount: number;
  };
  anomalies: BiAnomaliesInfo;
  charts: {
    trend: BiChartPayload | null;
    area: BiChartPayload | null;
    categoryBar: BiChartPayload | null;
    regionPie: BiChartPayload | null;
    comparison: BiChartPayload | null;
    histogram: BiChartPayload | null;
    scatter: BiChartPayload | null;
    heatmap: BiChartPayload | null;
  };
}

export interface BiWidgetSpec {
  id: string;
  title: string;
  chartType: BiChartType;
  xCol?: string;
  yCol?: string;
  seriesCol?: string;
  agg: BiAggType;
  limit: number;
  aiRationale?: string;
  question?: string;
}

export interface BiSavedDashboard {
  id: string;
  title: string;
  description?: string;
  datasetId: string;
  datasetName: string;
  widgets: BiWidgetSpec[];
  updatedAt: string;
}

export interface BiAiRecommendation {
  title: string;
  chartType: BiChartType;
  xCol?: string;
  yCol?: string;
  seriesCol?: string;
  agg: BiAggType;
  limit: number;
  rationale: string;
  warning?: string;
}

/* ---------- Módulo Relatórios Executivos ---------- */
export interface ReportTableBlock {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}

export interface ExecutiveReportRecord {
  id: string;
  title: string;
  category: string;
  author: string;
  datasetId: string;
  datasetName: string;
  datasetInfo: {
    id: string;
    name: string;
    originalFileName: string;
    sourceType: string;
    sizeLabel: string;
    rowCount: number;
    columnCount: number;
    qualityScore: number;
    duplicateRowCount: number;
    totalNullCount: number;
  };
  createdAt: string;
  analysisDateLabel: string;
  aiGenerated: boolean;
  confidenceLevel: 'alta' | 'moderada' | 'limitada';
  dataLimitations: string;
  executiveSummary: string;
  comparisonsSummary: string;
  trendsSummary: string;
  anomaliesSummary: string;
  keyFindings: string[];
  conclusions: string;
  recommendations: string[];
  metrics: { label: string; value: string; delta?: string }[];
  tables: ReportTableBlock[];
  charts: {
    trend: BiChartPayload | null;
    area: BiChartPayload | null;
    categoryBar: BiChartPayload | null;
    regionPie: BiChartPayload | null;
    comparison: BiChartPayload | null;
    histogram: BiChartPayload | null;
    scatter: BiChartPayload | null;
    heatmap: BiChartPayload | null;
  };
  anomalies: BiAnomaliesInfo;
}


