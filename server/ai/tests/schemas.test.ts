import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_AGENT_ROLES,
  AI_PROVIDER_IDS,
  AI_PROVIDER_LABELS,
  AI_TASK_CATEGORIES,
  isAIAgentRole,
  isAIProviderId,
  type AIProviderConfig,
  type AIProviderRuntimeConfig,
  type AISettings,
} from '../schemas/providerConfig.ts';
import {
  emptyUsage,
  type AIExecutionResult,
  type AIProviderResponse,
} from '../schemas/aiResponse.ts';

test('isAIProviderId aceita apenas provedores suportados e rejeita inválidos', () => {
  for (const id of AI_PROVIDER_IDS) {
    assert.equal(isAIProviderId(id), true);
    assert.ok(AI_PROVIDER_LABELS[id]);
  }
  for (const invalid of ['', 'gpt4', 'GEMINI', 'anthropic', null, undefined, 123, {}]) {
    assert.equal(isAIProviderId(invalid), false);
  }
});

test('isAIAgentRole aceita apenas papéis suportados e rejeita inválidos', () => {
  for (const role of AI_AGENT_ROLES) {
    assert.equal(isAIAgentRole(role), true);
  }
  for (const invalid of ['', 'admin', 'SQL_AGENT', null, undefined, 42, []]) {
    assert.equal(isAIAgentRole(invalid), false);
  }
  assert.equal(AI_TASK_CATEGORIES.length, 7);
});

test('emptyUsage retorna objeto zerado e independente por chamada', () => {
  const first = emptyUsage();
  const second = emptyUsage();
  assert.deepEqual(first, { input_tokens: 0, output_tokens: 0, total_tokens: 0 });
  first.input_tokens = 10;
  assert.equal(second.input_tokens, 0);
});

test('contratos compostos de configuração e resposta preservam compatibilidade', () => {
  const providerConfig: AIProviderConfig = {
    id: 'gemini',
    label: 'Google Gemini',
    enabled: true,
    model: 'gemini-helium',
    apiKeyEnv: 'GEMINI_API_KEY',
    baseUrl: 'https://generativelanguage.googleapis.com',
    priority: 10,
    maxRequestsPerDay: 500,
    monthlyBudgetUsd: 50,
    inputCostPerMillion: 0.1,
    outputCostPerMillion: 0.4,
  };
  const runtimeConfig: AIProviderRuntimeConfig = {
    id: providerConfig.id,
    model: providerConfig.model,
    baseUrl: providerConfig.baseUrl,
    inputCostPerMillion: providerConfig.inputCostPerMillion,
    outputCostPerMillion: providerConfig.outputCostPerMillion,
    apiKey: 'test-only',
    timeoutMs: 30_000,
  };
  const settings: Partial<AISettings> = {
    mode: 'auto',
    defaultProvider: 'gemini',
    agentAssignments: {
      orchestrator: 'auto',
      sql_agent: 'gemini',
      python_agent: 'claude',
      viz_agent: 'deepseek',
      analyst_agent: 'openai',
    },
  };
  const response: AIProviderResponse = {
    provider: 'claude',
    model: 'claude-test',
    response_text: 'ok',
    status: 'success',
    execution_time: 120,
    token_usage: emptyUsage(),
    estimated_cost: 0,
    tool_calls: [{ name: 'run_sql', arguments: { sql: 'SELECT 1' } }],
    error_message: null,
    task: 'generate_sql',
    timestamp: new Date().toISOString(),
    fallback_from: 'gemini',
    attempts: [
      { provider: 'gemini', status: 'timeout', execution_time: 5000, error_message: 'timeout' },
      { provider: 'claude', status: 'success', execution_time: 120, error_message: null },
    ],
  };
  const execution: AIExecutionResult = {
    mode: 'auto',
    routing: {
      provider: 'claude',
      score: 95,
      reasons: ['Prioridade configurada'],
      candidates: [{ provider: 'claude', score: 95, reasons: ['Prioridade configurada'] }],
    },
    responses: [response],
  };

  assert.equal(runtimeConfig.id, providerConfig.id);
  assert.equal(settings.defaultProvider, 'gemini');
  assert.equal(execution.routing?.candidates[0].provider, 'claude');
  assert.equal(execution.responses[0].attempts?.length, 2);
});
