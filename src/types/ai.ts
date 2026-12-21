export type AIProviderId = 'gemini' | 'claude' | 'deepseek' | 'openai';

export const AI_PROVIDER_IDS: AIProviderId[] = ['gemini', 'claude', 'deepseek', 'openai'];

export type AICapability =
  | 'text'
  | 'json'
  | 'analysis'
  | 'sql'
  | 'python'
  | 'interpretation'
  | 'report'
  | 'reasoning'
  | 'tools'
  | 'vision'
  | 'long_context';

export type AIExecutionMode = 'manual' | 'auto' | 'compare';
export type PrivacyPolicy = 'allowed' | 'ask' | 'blocked';
export type ProviderConnectionState =
  | 'connected'
  | 'not_configured'
  | 'unavailable'
  | 'limit_reached'
  | 'auth_error'
  | 'unknown';

export type AIAgentRole =
  | 'orchestrator'
  | 'sql_agent'
  | 'python_agent'
  | 'viz_agent'
  | 'analyst_agent';

export type AITaskCategory =
  | 'general_question'
  | 'data_analysis'
  | 'sql_generation'
  | 'python_generation'
  | 'statistical_interpretation'
  | 'executive_report'
  | 'complex_reasoning';

export const AI_AGENT_ROLES: AIAgentRole[] = [
  'orchestrator',
  'sql_agent',
  'python_agent',
  'viz_agent',
  'analyst_agent',
];

export const AI_TASK_CATEGORIES: AITaskCategory[] = [
  'general_question',
  'data_analysis',
  'sql_generation',
  'python_generation',
  'statistical_interpretation',
  'executive_report',
  'complex_reasoning',
];

export const AI_PROVIDER_LABELS: Record<AIProviderId, string> = {
  gemini: 'Gemini',
  claude: 'Claude',
  deepseek: 'DeepSeek',
  openai: 'ChatGPT',
};

export const AI_AGENT_LABELS: Record<AIAgentRole, string> = {
  orchestrator: 'Orquestrador',
  sql_agent: 'Agente SQL',
  python_agent: 'Agente Python',
  viz_agent: 'Agente Visualização',
  analyst_agent: 'Agente Analista',
};

export const AI_TASK_LABELS: Record<AITaskCategory, string> = {
  general_question: 'Perguntas gerais',
  data_analysis: 'Análise de dados',
  sql_generation: 'Geração de SQL',
  python_generation: 'Programação Python',
  statistical_interpretation: 'Interpretação estatística',
  executive_report: 'Relatórios executivos',
  complex_reasoning: 'Raciocínio complexo',
};

export interface AICapabilities {
  provider: AIProviderId;
  models: string[];
  capabilities: AICapability[];
  supportsJsonMode: boolean;
  supportsToolCalling: boolean;
  maxContextTokens: number | null;
  modalities: string[];
  notes?: string;
}

export interface ProviderConnectionStatus {
  provider: AIProviderId;
  status: ProviderConnectionState;
  checkedAt: string | null;
  latencyMs: number | null;
  message?: string;
  model: string | null;
}

export interface AIProviderUsageStats {
  provider: AIProviderId;
  calls: number;
  successes: number;
  failures: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastUsedAt: string | null;
  requestsToday: number;
  costTodayUsd: number;
}

export interface AIProviderConfig {
  id: AIProviderId;
  label: string;
  enabled: boolean;
  model: string;
  apiKeyEnv: string;
  baseUrl: string;
  priority: number;
  maxRequestsPerDay: number;
  monthlyBudgetUsd: number;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
}

export interface AIProviderPublicConfig extends AIProviderConfig {
  hasApiKey: boolean;
  configured: boolean;
  capabilities: AICapabilities;
  connection: ProviderConnectionStatus;
  usage: AIProviderUsageStats;
}

export interface AISettings {
  mode: AIExecutionMode;
  defaultProvider: AIProviderId;
  providers: Record<AIProviderId, AIProviderConfig>;
  agentAssignments: Record<AIAgentRole, AIProviderId | 'auto'>;
  routingRules: Partial<Record<AITaskCategory, AIProviderId[]>>;
  allowFallback: boolean;
  sharingPolicy: PrivacyPolicy;
  requestTimeoutMs: number;
  comparisonWeights: {
    content: number;
    numbers: number;
    structure: number;
    length: number;
    latency: number;
  };
}

export type AIResponseStatus =
  | 'success'
  | 'error'
  | 'timeout'
  | 'auth_error'
  | 'rate_limited'
  | 'unavailable'
  | 'blocked';

export interface AITokenUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

export interface AIToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AIProviderResponse {
  provider: AIProviderId;
  model: string;
  response_text: string;
  status: AIResponseStatus;
  execution_time: number;
  token_usage: AITokenUsage | null;
  estimated_cost: number | null;
  tool_calls: AIToolCall[];
  error_message: string | null;
  task: string;
  timestamp: string;
  fallback_from?: AIProviderId;
  attempts?: {
    provider: AIProviderId;
    status: AIResponseStatus;
    execution_time: number;
    error_message: string | null;
  }[];
}

export interface AIComparisonEntry {
  provider: AIProviderId;
  response: AIProviderResponse;
  quality: {
    hasContent: boolean;
    hasNumbers: boolean;
    hasStructure: boolean;
    lengthScore: number;
    latencyScore: number;
  };
  qualityScore: number;
}

export interface AINumericDivergence {
  metric: string;
  values: Record<string, number>;
  spreadPercent: number;
  divergent: boolean;
}

export interface AIComparisonResult {
  prompt: string;
  entries: AIComparisonEntry[];
  numericDivergences: AINumericDivergence[];
  conceptualNotes: string[];
  generatedAt: string;
}

export interface AIExecutionResult {
  mode: 'manual' | 'auto';
  routing?: {
    provider: AIProviderId;
    score: number;
    reasons: string[];
    candidates: { provider: AIProviderId; score: number; reasons: string[] }[];
  };
  responses: AIProviderResponse[];
}
