import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIProviderFactory } from '../factory/aiProviderFactory.ts';
import { ProviderRegistry } from '../registry/providerRegistry.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';
import { IntelligentRouter } from '../router/intelligentRouter.ts';
import { normalizeAIRequest } from '../schemas/aiRequest.ts';
import { AIProviderResponse } from '../schemas/aiResponse.ts';
import { makeMockStrategy } from './helpers/mockStrategy.ts';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-router-'));
  const store = new ProviderSettingsStore(path.join(dir, 'providers.json'));
  const usage = new UsageTracker(path.join(dir, 'usage.json'));
  const registry = new ProviderRegistry()
    .register('gemini', () =>
      makeMockStrategy('gemini', {
        capabilities: ['text', 'json', 'analysis', 'reasoning', 'report'],
        latencyMs: 100,
      })
    )
    .register('openai', () =>
      makeMockStrategy('openai', {
        capabilities: ['text', 'json', 'sql', 'python', 'reasoning', 'interpretation'],
        latencyMs: 300,
      })
    );
  const factory = new AIProviderFactory(registry, store, usage);
  const router = new IntelligentRouter(factory, store, usage);
  return { dir, store, usage, factory, router };
}

function withKeys<T>(fn: () => T): T {
  const previousGemini = process.env.GEMINI_API_KEY;
  const previousOpenAI = process.env.OPENAI_API_KEY;
  const previousClaude = process.env.ANTHROPIC_API_KEY;
  const previousDeepSeek = process.env.DEEPSEEK_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini';
  process.env.OPENAI_API_KEY = 'test-openai';
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  try {
    return fn();
  } finally {
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    if (previousOpenAI === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAI;
    if (previousClaude !== undefined) process.env.ANTHROPIC_API_KEY = previousClaude;
    if (previousDeepSeek !== undefined) process.env.DEEPSEEK_API_KEY = previousDeepSeek;
  }
}

test('roteador escolhe provedor com capacidade de SQL', () => {
  withKeys(() => {
    const { dir, router } = setup();
    const decision = router.select(
      normalizeAIRequest({ prompt: 'Gere uma consulta', category: 'sql_generation' })
    );
    assert.equal(decision.provider, 'openai');
    assert.ok(decision.reasons.some((reason) => /sql/i.test(reason)));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('regra de roteamento configurável altera a seleção', () => {
  withKeys(() => {
    const { dir, store, router } = setup();
    store.update({ routingRules: { complex_reasoning: ['gemini'] } });
    const decision = router.select(
      normalizeAIRequest({ prompt: 'Resolva', category: 'complex_reasoning' })
    );
    assert.equal(decision.provider, 'gemini');
    assert.ok(decision.reasons.some((reason) => /Regra de roteamento/.test(reason)));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('atribuição explícita de agente prevalece sobre preferência de tarefa', () => {
  withKeys(() => {
    const { dir, store, router } = setup();
    store.update({
      routingRules: { sql_generation: ['openai'] },
      agentAssignments: {
        ...store.get().agentAssignments,
        sql_agent: 'gemini',
      },
    });
    const decision = router.select(
      normalizeAIRequest({
        prompt: 'Gere SQL',
        category: 'sql_generation',
        agentRole: 'sql_agent',
      })
    );
    assert.equal(decision.provider, 'gemini');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('roteador respeita limite diário de chamadas', () => {
  withKeys(() => {
    const { dir, store, usage, router } = setup();
    store.updateProvider('openai', { maxRequestsPerDay: 1 });
    const response: AIProviderResponse = {
      provider: 'openai',
      model: 'gpt-test',
      response_text: 'ok',
      status: 'success',
      execution_time: 10,
      token_usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      estimated_cost: 0.0001,
      tool_calls: [],
      error_message: null,
      task: 'generate_response',
      timestamp: new Date().toISOString(),
    };
    usage.record('openai', response);
    const decision = router.select(normalizeAIRequest({ prompt: 'Gere SQL', category: 'sql_generation' }));
    assert.equal(decision.provider, 'gemini');
    assert.equal(decision.candidates.some((candidate) => candidate.provider === 'openai'), false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('roteador sem provedores configurados retorna erro claro', () => {
  const previous = AI_PROVIDER_KEYS().map((key) => [key, process.env[key]] as const);
  for (const key of AI_PROVIDER_KEYS()) delete process.env[key];
  try {
    const { dir, router } = setup();
    assert.throws(
      () => router.select(normalizeAIRequest({ prompt: 'Oi' })),
      /Nenhum provedor de IA habilitado/
    );
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    for (const [key, value] of previous) {
      if (value !== undefined) process.env[key] = value;
    }
  }
});

function AI_PROVIDER_KEYS(): string[] {
  return ['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'DEEPSEEK_API_KEY', 'OPENAI_API_KEY'];
}
