import { AIProviderId, AITaskType } from './providerConfig.ts';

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

export interface AIAttemptRecord {
  provider: AIProviderId;
  status: AIResponseStatus;
  execution_time: number;
  error_message: string | null;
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
  task: AITaskType;
  timestamp: string;
  fallback_from?: AIProviderId;
  attempts?: AIAttemptRecord[];
}

export interface AIQualityCriteria {
  hasContent: boolean;
  hasNumbers: boolean;
  hasStructure: boolean;
  lengthScore: number;
  latencyScore: number;
}

export interface AIComparisonEntry {
  provider: AIProviderId;
  response: AIProviderResponse;
  quality: AIQualityCriteria;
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

export function emptyUsage(): AITokenUsage {
  return { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
}
