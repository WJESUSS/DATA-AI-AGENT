/**
 * Fonte única no frontend para contratos de IA, reexportados diretamente de
 * server/ai/schemas (sem duplicar interfaces nem gerar dependências circulares).
 */
export type {
  AIProviderId,
  AICapability,
  AIExecutionMode,
  PrivacyPolicy,
  ProviderConnectionState,
  AIAgentRole,
  AITaskCategory,
  AICapabilities,
  ProviderConnectionStatus,
  AIProviderUsageStats,
  AIProviderConfig,
  AIProviderPublicConfig,
  AISettings,
} from '../../server/ai/schemas/providerConfig.ts';

export type {
  AIResponseStatus,
  AITokenUsage,
  AIToolCall,
  AIProviderResponse,
  AIComparisonEntry,
  AINumericDivergence,
  AIComparisonResult,
  AIExecutionResult,
} from '../../server/ai/schemas/aiResponse.ts';

import {
  AI_AGENT_ROLES as SERVER_AGENT_ROLES,
  AI_PROVIDER_IDS as SERVER_PROVIDER_IDS,
  AI_TASK_CATEGORIES as SERVER_TASK_CATEGORIES,
  type AIAgentRole,
  type AIProviderId,
  type AITaskCategory,
} from '../../server/ai/schemas/providerConfig.ts';

export const AI_PROVIDER_IDS: AIProviderId[] = [...SERVER_PROVIDER_IDS];
export const AI_AGENT_ROLES: AIAgentRole[] = [...SERVER_AGENT_ROLES];
export const AI_TASK_CATEGORIES: AITaskCategory[] = [...SERVER_TASK_CATEGORIES];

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
