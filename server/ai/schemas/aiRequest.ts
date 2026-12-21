import {
  AIAgentRole,
  AIExecutionMode,
  AIProviderId,
  AITaskCategory,
  AITaskType,
} from './providerConfig.ts';

export type JsonSchema = Record<string, unknown>;

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIRequest {
  task?: AITaskType;
  category?: AITaskCategory;
  prompt: string;
  systemInstruction?: string;
  messages?: AIMessage[];
  jsonSchema?: JsonSchema;
  temperature?: number;
  maxOutputTokens?: number;
  provider?: AIProviderId;
  providers?: AIProviderId[];
  mode?: AIExecutionMode;
  agentRole?: AIAgentRole;
  allowExternalSharing?: boolean;
  metadata?: Record<string, string | number | boolean>;
}

export interface NormalizedAIRequest {
  task: AITaskType;
  category: AITaskCategory;
  prompt: string;
  systemInstruction?: string;
  messages: AIMessage[];
  jsonSchema?: JsonSchema;
  temperature?: number;
  maxOutputTokens?: number;
  provider?: AIProviderId;
  providers: AIProviderId[];
  mode?: AIExecutionMode;
  agentRole?: AIAgentRole;
  allowExternalSharing: boolean;
  metadata: Record<string, string | number | boolean>;
}

export interface AICompareRequest {
  prompt: string;
  providers: AIProviderId[];
  systemInstruction?: string;
  jsonSchema?: JsonSchema;
  temperature?: number;
  maxOutputTokens?: number;
  allowExternalSharing?: boolean;
}

const MAX_PROMPT_CHARS = 60_000;

export function normalizeAIRequest(input: AIRequest): NormalizedAIRequest {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt) throw new Error('O campo "prompt" é obrigatório.');
  if (prompt.length > MAX_PROMPT_CHARS) {
    throw new Error(`O prompt excede o limite de ${MAX_PROMPT_CHARS} caracteres.`);
  }
  return {
    task: input.task ?? 'generate_response',
    category: input.category ?? 'general_question',
    prompt,
    systemInstruction: input.systemInstruction?.trim() || undefined,
    messages: Array.isArray(input.messages) ? input.messages.slice(-20) : [],
    jsonSchema: input.jsonSchema,
    temperature: input.temperature,
    maxOutputTokens: input.maxOutputTokens,
    provider: input.provider,
    providers: Array.isArray(input.providers) ? input.providers : [],
    mode: input.mode,
    agentRole: input.agentRole,
    allowExternalSharing: input.allowExternalSharing === true,
    metadata: input.metadata ?? {},
  };
}
