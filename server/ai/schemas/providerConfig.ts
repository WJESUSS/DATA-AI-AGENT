export type AIProviderId = 'gemini' | 'claude' | 'deepseek' | 'openai';

export const AI_PROVIDER_IDS: readonly AIProviderId[] = [
  'gemini',
  'claude',
  'deepseek',
  'openai',
] as const;

export const AI_PROVIDER_LABELS: Record<AIProviderId, string> = {
  gemini: 'Google Gemini',
  claude: 'Claude (Anthropic)',
  deepseek: 'DeepSeek',
  openai: 'ChatGPT (OpenAI)',
};

export function isAIProviderId(value: unknown): value is AIProviderId {
  return typeof value === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(value);
}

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

export type AITaskCategory =
  | 'general_question'
  | 'data_analysis'
  | 'sql_generation'
  | 'python_generation'
  | 'statistical_interpretation'
  | 'executive_report'
  | 'complex_reasoning';

export const AI_TASK_CATEGORIES: readonly AITaskCategory[] = [
  'general_question',
  'data_analysis',
  'sql_generation',
  'python_generation',
  'statistical_interpretation',
  'executive_report',
  'complex_reasoning',
] as const;

export type AITaskType =
  | 'generate_response'
  | 'analyze_data'
  | 'generate_sql'
  | 'generate_python'
  | 'interpret_results'
  | 'check_connection'
  | 'get_capabilities';

export type AIExecutionMode = 'manual' | 'auto' | 'compare';

export type PrivacyPolicy = 'allowed' | 'ask' | 'blocked';

export type AIAgentRole =
  | 'orchestrator'
  | 'sql_agent'
  | 'python_agent'
  | 'viz_agent'
  | 'analyst_agent';

export const AI_AGENT_ROLES: readonly AIAgentRole[] = [
  'orchestrator',
  'sql_agent',
  'python_agent',
  'viz_agent',
  'analyst_agent',
] as const;

export function isAIAgentRole(value: unknown): value is AIAgentRole {
  return typeof value === 'string' && (AI_AGENT_ROLES as readonly string[]).includes(value);
}

export type ProviderConnectionState =
  | 'connected'
  | 'not_configured'
  | 'unavailable'
  | 'limit_reached'
  | 'auth_error'
  | 'unknown';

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

export interface AIProviderRuntimeConfig {
  id: AIProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
}

export interface AICapabilities {
  provider: AIProviderId;
  models: string[];
  capabilities: AICapability[];
  supportsJsonMode: boolean;
  supportsToolCalling: boolean;
  maxContextTokens: number | null;
  modalities: ('text' | 'image' | 'audio' | 'file')[];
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
