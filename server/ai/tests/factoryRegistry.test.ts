import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIProviderFactory } from '../factory/aiProviderFactory.ts';
import { ProviderRegistry, createDefaultProviderRegistry } from '../registry/providerRegistry.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';
import { AIProviderRuntimeConfig } from '../schemas/providerConfig.ts';
import { AIProviderError } from '../shared/errors.ts';
import { makeMockStrategy } from './helpers/mockStrategy.ts';

function tempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-factory-'));
  return {
    dir,
    settings: path.join(dir, 'providers.json'),
    usage: path.join(dir, 'usage.json'),
  };
}

const runtime: AIProviderRuntimeConfig = {
  id: 'gemini',
  model: 'gemini-test',
  apiKey: 'key',
  baseUrl: 'https://gemini.test',
  timeoutMs: 1_000,
  inputCostPerMillion: 1,
  outputCostPerMillion: 2,
};

test('ProviderRegistry registra e cria estratégias dinamicamente', () => {
  const registry = new ProviderRegistry().register('gemini', () => makeMockStrategy('gemini'));
  assert.equal(registry.has('gemini'), true);
  assert.equal(registry.has('openai'), false);
  assert.deepEqual(registry.list(), ['gemini']);
  assert.equal(registry.create('gemini', runtime).id, 'gemini');
  assert.throws(() => registry.create('openai', runtime), /não registrado/);
});

test('AIProviderFactory valida configuração e credenciais', () => {
  const paths = tempPaths();
  const store = new ProviderSettingsStore(paths.settings);
  const usage = new UsageTracker(paths.usage);
  const factory = new AIProviderFactory(createDefaultProviderRegistry(), store, usage);

  const previousOpenAI = process.env.OPENAI_API_KEY;
  const previousClaude = process.env.ANTHROPIC_API_KEY;
  process.env.OPENAI_API_KEY = 'test-openai-key';
  delete process.env.ANTHROPIC_API_KEY;

  try {
    assert.equal(factory.hasApiKey('openai'), true);
    assert.equal(factory.isConfigured('openai'), true);
    assert.equal(factory.create('openai').id, 'openai');

    assert.equal(factory.isConfigured('claude'), false);
    assert.throws(
      () => factory.create('claude'),
      (err: unknown) => err instanceof AIProviderError && err.statusCode === 503
    );

    const capabilities = factory.describe('claude');
    assert.equal(capabilities.provider, 'claude');
    assert.ok(capabilities.capabilities.includes('text'));
  } finally {
    if (previousOpenAI === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAI;
    if (previousClaude !== undefined) process.env.ANTHROPIC_API_KEY = previousClaude;
    fs.rmSync(paths.dir, { recursive: true, force: true });
  }
});

test('ProviderSettingsStore persiste apenas configurações não sensíveis', () => {
  const paths = tempPaths();
  const store = new ProviderSettingsStore(paths.settings);
  store.updateProvider('openai', { enabled: false, model: 'gpt-custom' });
  const raw = fs.readFileSync(paths.settings, 'utf-8');
  assert.match(raw, /gpt-custom/);
  assert.doesNotMatch(raw, /apiKey"|sk-/);
  const reloaded = new ProviderSettingsStore(paths.settings);
  assert.equal(reloaded.getProvider('openai').model, 'gpt-custom');
  assert.equal(reloaded.getProvider('openai').enabled, false);
  fs.rmSync(paths.dir, { recursive: true, force: true });
});
