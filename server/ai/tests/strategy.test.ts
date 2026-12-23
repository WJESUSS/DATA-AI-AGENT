import test from 'node:test';
import assert from 'node:assert/strict';
import { AIContext } from '../context/aiContext.ts';
import { ClaudeStrategy } from '../providers/claudeStrategy.ts';
import { DeepSeekStrategy } from '../providers/deepseekStrategy.ts';
import { GeminiStrategy } from '../providers/geminiStrategy.ts';
import { OpenAIStrategy } from '../providers/openaiStrategy.ts';
import { normalizeAIRequest } from '../schemas/aiRequest.ts';
import { AIProviderRuntimeConfig } from '../schemas/providerConfig.ts';
import { HttpTransport } from '../shared/http.ts';
import { makeMockStrategy } from './helpers/mockStrategy.ts';

function runtime(id: AIProviderRuntimeConfig['id'], baseUrl: string): AIProviderRuntimeConfig {
  return {
    id,
    model: `${id}-test-model`,
    apiKey: 'test-key',
    baseUrl,
    timeoutMs: 5_000,
    inputCostPerMillion: 1,
    outputCostPerMillion: 2,
  };
}

function jsonTransport(payload: unknown, status = 200): HttpTransport {
  return async () => ({
    status,
    ok: status >= 200 && status < 300,
    text: JSON.stringify(payload),
    json: payload,
  });
}

const request = normalizeAIRequest({ prompt: 'Resuma os dados', systemInstruction: 'Seja breve' });

test('OpenAIStrategy normaliza texto, tokens e custo estimado', async () => {
  const strategy = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1'),
    jsonTransport({
      model: 'gpt-test',
      choices: [{ message: { content: 'Resposta da OpenAI' } }],
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
    })
  );

  const response = await strategy.generateResponse(request);
  assert.equal(response.status, 'success');
  assert.equal(response.provider, 'openai');
  assert.equal(response.response_text, 'Resposta da OpenAI');
  assert.deepEqual(response.token_usage, {
    input_tokens: 100,
    output_tokens: 50,
    total_tokens: 150,
  });
  assert.equal(response.estimated_cost, 0.0002);
  assert.equal(response.error_message, null);
});

test('OpenAIStrategy mapeia falha de autenticação', async () => {
  const strategy = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1'),
    jsonTransport({ error: { message: 'invalid api key' } }, 401)
  );
  const response = await strategy.generateResponse(request);
  assert.equal(response.status, 'auth_error');
  assert.match(response.error_message ?? '', /autenticação/i);
});

test('OpenAIStrategy mapeia timeout do transporte', async () => {
  const timeoutTransport: HttpTransport = async () => {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    throw err;
  };
  const strategy = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1'),
    timeoutTransport
  );
  const response = await strategy.generateResponse(request);
  assert.equal(response.status, 'timeout');
});

test('OpenAIStrategy preserva corpo não-JSON na mensagem de erro', async () => {
  const strategy = new OpenAIStrategy(runtime('openai', 'https://api.openai.test/v1'), async () => ({
    status: 200,
    ok: true,
    text: '<html>upstream error</html>',
    json: null,
  }));
  const response = await strategy.generateResponse(request);
  assert.equal(response.status, 'error');
  assert.match(response.error_message ?? '', /HTTP 200/);
  assert.match(response.error_message ?? '', /upstream error/);
});

test('ClaudeStrategy normaliza blocos de conteúdo e uso', async () => {
  const strategy = new ClaudeStrategy(
    runtime('claude', 'https://api.anthropic.test'),
    jsonTransport({
      model: 'claude-test',
      content: [
        { type: 'text', text: 'Primeira parte.' },
        { type: 'text', text: 'Segunda parte.' },
      ],
      usage: { input_tokens: 20, output_tokens: 30 },
    })
  );
  const response = await strategy.interpretResults(request);
  assert.equal(response.status, 'success');
  assert.equal(response.response_text, 'Primeira parte.\nSegunda parte.');
  assert.equal(response.token_usage?.total_tokens, 50);
});

test('GeminiStrategy usa transporte injetado e normaliza resposta', async () => {
  const strategy = new GeminiStrategy(
    runtime('gemini', 'https://gemini.test/v1beta'),
    async () => ({
      text: 'Resposta do Gemini',
      model: 'gemini-test',
      usage: { input_tokens: 5, output_tokens: 7, total_tokens: 12 },
    })
  );
  const response = await strategy.analyzeData(request);
  assert.equal(response.status, 'success');
  assert.equal(response.provider, 'gemini');
  assert.equal(response.response_text, 'Resposta do Gemini');
  assert.equal(response.token_usage?.total_tokens, 12);
});

test('DeepSeekStrategy expõe id e capacidades próprias', () => {
  const strategy = new DeepSeekStrategy(runtime('deepseek', 'https://api.deepseek.test'));
  assert.equal(strategy.id, 'deepseek');
  assert.ok(strategy.getCapabilities().capabilities.includes('reasoning'));
});

test('AIContext permite trocar a estratégia em tempo de execução', async () => {
  const context = new AIContext(makeMockStrategy('gemini', { text: 'via gemini' }));
  assert.equal(context.providerId, 'gemini');
  const first = await context.generateResponse(request);
  assert.equal(first.response_text, 'via gemini');

  context.setStrategy(makeMockStrategy('openai', { text: 'via openai' }));
  assert.equal(context.providerId, 'openai');
  const second = await context.generateResponse(request);
  assert.equal(second.provider, 'openai');
  assert.equal(second.response_text, 'via openai');
});

test('ClaudeStrategy extrai tool_use, rejeita resposta vazia e valida checkConnection', async () => {
  const withTool = new ClaudeStrategy(
    runtime('claude', 'https://api.anthropic.test/'),
    jsonTransport({
      model: 'claude-tool',
      content: [
        { type: 'text', text: 'Executando consulta.' },
        { type: 'tool_use', id: 't1', name: 'run_sql', input: { sql: 'SELECT 1' } },
      ],
      usage: { input_tokens: 10, output_tokens: 15 },
    })
  );
  const res = await withTool.generateSQL(request);
  assert.equal(res.status, 'success');
  assert.deepEqual(res.tool_calls, [
    { id: 't1', name: 'run_sql', arguments: { sql: 'SELECT 1' } },
  ]);

  const empty = new ClaudeStrategy(
    runtime('claude', 'https://api.anthropic.test'),
    jsonTransport({ content: [{ type: 'text', text: '   ' }] })
  );
  const emptyRes = await empty.generateResponse(request);
  assert.equal(emptyRes.status, 'error');
  assert.match(emptyRes.error_message ?? '', /resposta vazia/i);

  const okConn = await withTool.checkConnection();
  assert.equal(okConn.status, 'connected');
  assert.equal(okConn.provider, 'claude');

  const authFail = new ClaudeStrategy(
    runtime('claude', 'https://api.anthropic.test'),
    jsonTransport({ error: { message: 'unauthorized' } }, 401)
  );
  assert.equal((await authFail.checkConnection()).status, 'auth_error');
});

test('GeminiStrategy rejeita resposta vazia e valida checkConnection com sucesso e timeout', async () => {
  const empty = new GeminiStrategy(
    runtime('gemini', 'https://gemini.test/v1beta/'),
    async () => ({ text: '   ' })
  );
  const emptyRes = await empty.generateResponse(request);
  assert.equal(emptyRes.status, 'error');
  assert.match(emptyRes.error_message ?? '', /vazia/i);

  const ok = new GeminiStrategy(
    runtime('gemini', 'https://gemini.test/v1beta/'),
    async () => ({ text: 'ok' }),
    jsonTransport({ models: [] })
  );
  const status = await ok.checkConnection();
  assert.equal(status.status, 'connected');
  assert.equal(status.provider, 'gemini');

  const timedOut = new GeminiStrategy(
    runtime('gemini', 'https://gemini.test/v1beta'),
    async () => ({ text: 'ok' }),
    async () => {
      const err = new Error('timeout');
      err.name = 'AbortError';
      throw err;
    }
  );
  assert.equal((await timedOut.checkConnection()).status, 'unavailable');
});

test('OpenAIStrategy trata tool_calls inválidos, resposta vazia e rate limit no checkConnection', async () => {
  const withTool = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1/'),
    jsonTransport({
      choices: [
        {
          message: {
            content: 'Feito.',
            tool_calls: [
              { id: 'c1', function: { name: 'calc', arguments: '{invalido' } },
            ],
          },
        },
      ],
    })
  );
  const res = await withTool.generateResponse(request);
  assert.equal(res.status, 'success');
  assert.deepEqual(res.tool_calls, [
    { id: 'c1', name: 'calc', arguments: { raw: '{invalido' } },
  ]);

  const empty = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1'),
    jsonTransport({ choices: [{ message: { content: '  ' } }] })
  );
  const emptyRes = await empty.generateResponse(request);
  assert.equal(emptyRes.status, 'error');
  assert.match(emptyRes.error_message ?? '', /resposta vazia/i);

  const limited = new OpenAIStrategy(
    runtime('openai', 'https://api.openai.test/v1'),
    jsonTransport({ error: { message: 'rate limit' } }, 429)
  );
  assert.equal((await limited.checkConnection()).status, 'limit_reached');
});
