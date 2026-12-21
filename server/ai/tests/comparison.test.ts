import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIService, extractLabeledNumbers, parseNumberToken } from '../service/aiService.ts';
import { AIProviderFactory } from '../factory/aiProviderFactory.ts';
import { FallbackManager } from '../fallback/fallbackManager.ts';
import { IntelligentRouter } from '../router/intelligentRouter.ts';
import { ProviderRegistry } from '../registry/providerRegistry.ts';
import { createDefaultProviderRegistry } from '../registry/providerRegistry.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';
import { makeMockStrategy } from './helpers/mockStrategy.ts';

test('parseNumberToken entende formatos brasileiro e internacional', () => {
  assert.equal(parseNumberToken('1.234,56'), 1234.56);
  assert.equal(parseNumberToken('1,234.56'), 1234.56);
  assert.equal(parseNumberToken('R$ 1.500'), 1500);
  assert.equal(parseNumberToken('20%'), 20);
  assert.equal(parseNumberToken('abc'), null);
});

test('extractLabeledNumbers captura métricas rotuladas', () => {
  const numbers = extractLabeledNumbers('Receita: R$ 1.234,56\nMargem: 20%\nReceita: 999');
  assert.equal(numbers.receita, 1234.56);
  assert.equal(numbers.margem, 20);
});

test('AIService.comparar identifica divergências numéricas entre provedores', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-compare-'));
  const store = new ProviderSettingsStore(path.join(dir, 'providers.json'));
  const usage = new UsageTracker(path.join(dir, 'usage.json'));
  const registry = new ProviderRegistry()
    .register('gemini', () =>
      makeMockStrategy('gemini', { text: 'Receita: 1.000\nMargem: 20%' })
    )
    .register('openai', () =>
      makeMockStrategy('openai', { text: 'Receita: 1.500\nMargem: 25%' })
    );
  const factory = new AIProviderFactory(registry, store, usage);
  const router = new IntelligentRouter(factory, store, usage);
  const service = new AIService(factory, router, new FallbackManager(), usage, store);

  const previousGemini = process.env.GEMINI_API_KEY;
  const previousOpenAI = process.env.OPENAI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini';
  process.env.OPENAI_API_KEY = 'test-openai';
  try {
    const result = await service.compare({
      prompt: 'Compare o faturamento',
      providers: ['gemini', 'openai'],
      allowExternalSharing: true,
    });
    assert.equal(result.entries.length, 2);
    assert.deepEqual(
      result.entries.map((entry) => entry.provider).sort(),
      ['gemini', 'openai']
    );
    const revenue = result.numericDivergences.find((item) => item.metric === 'receita');
    assert.ok(revenue);
    assert.equal(revenue?.values.gemini, 1000);
    assert.equal(revenue?.values.openai, 1500);
    assert.equal(revenue?.divergent, true);
    assert.ok(result.conceptualNotes.length > 0);
  } finally {
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    if (previousOpenAI === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAI;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dados públicos da camada de IA nunca expõem chaves de API', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-secrets-'));
  const store = new ProviderSettingsStore(path.join(dir, 'providers.json'));
  const usage = new UsageTracker(path.join(dir, 'usage.json'));
  const factory = new AIProviderFactory(createDefaultProviderRegistry(), store, usage);
  const router = new IntelligentRouter(factory, store, usage);
  const service = new AIService(factory, router, new FallbackManager(), usage, store);

  const secret = 'sk-test-secret-nao-vazar-123';
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = secret;
  try {
    const serialized = JSON.stringify({
      providers: service.listProviders(),
      config: service.getConfig(),
      usage: service.getUsage(),
      capabilities: service.getCapabilities(),
    });
    assert.equal(serialized.includes(secret), false);
    assert.equal(serialized.includes('sk-test'), false);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AIService.comparar respeita política de privacidade bloqueada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-privacy-'));
  const store = new ProviderSettingsStore(path.join(dir, 'providers.json'));
  const usage = new UsageTracker(path.join(dir, 'usage.json'));
  const registry = new ProviderRegistry().register('gemini', () =>
    makeMockStrategy('gemini', { text: 'Resposta' })
  );
  const factory = new AIProviderFactory(registry, store, usage);
  const router = new IntelligentRouter(factory, store, usage);
  const service = new AIService(factory, router, new FallbackManager(), usage, store);
  store.update({ sharingPolicy: 'blocked' });

  const previousGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini';
  try {
    const result = await service.compare({ prompt: 'Pergunta', providers: ['gemini'] });
    assert.equal(result.entries[0].response.status, 'blocked');
  } finally {
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
