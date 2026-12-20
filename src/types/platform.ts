export type NavRoute =
  | 'overview'
  | 'analysis'
  | 'import'
  | 'database'
  | 'chat'
  | 'sql'
  | 'python'
  | 'dashboards'
  | 'reports'
  | 'history'
  | 'settings';

export type ColumnType = 'string' | 'number' | 'date' | 'boolean';

export interface DatasetColumn {
  name: string;
  type: ColumnType;
  nullCount: number;
  uniqueCount: number;
  sampleValues: string[];
}

export type DataSourceType = 'csv' | 'json' | 'postgresql' | 'bigquery' | 'api' | 'xlsx';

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
}

export interface ChatAttachment {
  type: 'code' | 'chart' | 'table' | 'metrics';
  title?: string;
  language?: 'sql' | 'python';
  code?: string;
  chartType?: 'bar' | 'area';
  chartData?: ChartPoint[];
  seriesLabels?: { primary: string; secondary?: string };
  columns?: string[];
  rows?: (string | number)[][];
  metrics?: AnalysisIndicator[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  datasetId?: string;
  attachments?: ChatAttachment[];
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

export interface WorkspaceSettings {
  userName: string;
  userEmail: string;
  userRole: string;
  organization: string;
  locale: 'pt-BR' | 'en-US';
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
