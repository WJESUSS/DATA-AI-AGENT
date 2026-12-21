import test from 'node:test';
import assert from 'node:assert/strict';
import { FallbackManager } from '../fallback/fallbackManager.ts';
import { AIProviderResponse } from '../schemas/aiResponse.ts';
import { AIProviderId } from '../schemas/providerConfig.ts';

function response(provider: AIProviderId, status: AIProviderResponse['status']): AIProviderResponse {
  return {
    provider,
    model: `${provider}-model`,
    response_text: status === 'success' ? 'ok' : '',
    status,
    execution_time: 10,
    token_usage: null,
    estimated_cost: null,
    tool_calls: [],
    error_message: status === 'success' ? null : `Falha em ${provider}`,
    task: 'generate_response',
    timestamp: new Date().toISOString(),
  };
}

test('fallback no modo automático registra tentativas e provedor de origem', async () => {
  const manager = new FallbackManager();
  const tried: AIProviderId[] = [];
  const result = await manager.run({
    primary: 'gemini',
    candidates: ['claude', 'openai'],
    allowFallback: true,
    mode: 'auto',
    run: async (provider) => {
      tried.push(provider);
      return provider === 'openai' ? response(provider, 'success') : response(provider, 'unavailable');
    },
  });
  assert.deepEqual(tried, ['gemini', 'claude', 'openai']);
  assert.equal(result.status, 'success');
  assert.equal(result.provider, 'openai');
  assert.equal(result.fallback_from, 'gemini');
  assert.equal(result.attempts.length, 3);
  assert.equal(result.attempts[0].status, 'unavailable');
});

test('fallback não ocorre no modo manual', async () => {
  const manager = new FallbackManager();
  const tried: AIProviderId[] = [];
  const result = await manager.run({
    primary: 'gemini',
    candidates: ['claude'],
    allowFallback: true,
    mode: 'manual',
    run: async (provider) => {
      tried.push(provider);
      return response(provider, 'unavailable');
    },
  });
  assert.deepEqual(tried, ['gemini']);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.fallback_from, undefined);
  assert.equal(result.attempts.length, 1);
});

test('fallback não ocorre quando desabilitado', async () => {
  const manager = new FallbackManager();
  let calls = 0;
  const result = await manager.run({
    primary: 'gemini',
    candidates: ['claude'],
    allowFallback: false,
    mode: 'auto',
    run: async (provider) => {
      calls += 1;
      return response(provider, 'timeout');
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.status, 'timeout');
});

test('fallback não é feito quando a resposta é bloqueada por privacidade', async () => {
  const manager = new FallbackManager();
  let calls = 0;
  const result = await manager.run({
    primary: 'gemini',
    candidates: ['claude'],
    allowFallback: true,
    mode: 'auto',
    run: async (provider) => {
      calls += 1;
      return response(provider, 'blocked');
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.status, 'blocked');
});
