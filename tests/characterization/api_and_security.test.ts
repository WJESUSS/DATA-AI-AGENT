import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const CSRF_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.getSetCookie?.() || [];
  const raw = setCookie.find((c) => c.startsWith('data_ai_sid=')) || res.headers.get('set-cookie') || '';
  const match = raw.match(/data_ai_sid=[^;]+/);
  return match ? match[0] : '';
}

async function createIsolatedSessionCookie(): Promise<{ cookie: string; csrfToken: string }> {
  const res = await fetch(`${BASE_URL}/api/health`);
  const setCookies = res.headers.getSetCookie?.() || [];
  const csrfCookie = setCookies.find((c) => c.startsWith('data_ai_csrf=')) || '';
  const csrfToken = csrfCookie.split(';')[0].slice('data_ai_csrf='.length);
  return {
    cookie: extractSessionCookie(res),
    csrfToken,
  };
}

test('health, headers de segurança e emissão de cookie de sessão', async () => {
  const res = await fetch(`${BASE_URL}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const setCookies = res.headers.getSetCookie?.() || [];
  const sidCookie = setCookies.find((c) => c.startsWith('data_ai_sid=')) || '';
  assert.ok(sidCookie.includes('HttpOnly'), 'cookie deve ter HttpOnly');
  assert.ok(sidCookie.includes('SameSite=Lax'), 'cookie deve ter SameSite=Lax');
  assert.ok(
    setCookies.some((c) => c.startsWith('data_ai_csrf=')),
    'cookie CSRF deve ser emitido'
  );

  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal(body.rateLimitActive, true);
  assert.equal(typeof body.providers, 'object');
});

test('CSRF bloqueia requisições mutantes sem X-Requested-With ou Origin correspondente', async () => {
  const res = await fetch(`${BASE_URL}/api/chat/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Tentativa CSRF' }),
  });
  assert.equal(res.status, 403);
  const body = (await res.json()) as { ok?: boolean; error?: string };
  assert.equal(body.ok, false);
  assert.match(String(body.error || ''), /CSRF/i);
});

test('upload: valida arquivo ausente, extensão inválida, magic bytes falsos e path traversal', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = { ...CSRF_HEADERS, ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...(cookie ? { Cookie: cookie } : {}) };

  // Listagem inicial vazia
  const listRes = await fetch(`${BASE_URL}/api/datasets`, { headers: baseHeaders });
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as { ok?: boolean; datasets?: unknown[] };
  assert.equal(listBody.ok, true);
  assert.ok(Array.isArray(listBody.datasets));

  // Upload sem arquivo
  const emptyForm = new FormData();
  const emptyRes = await fetch(`${BASE_URL}/api/datasets/upload`, {
    method: 'POST',
    headers: baseHeaders,
    body: emptyForm,
  });
  assert.equal(emptyRes.status, 400);

  // Upload com extensão bloqueada (.exe)
  const exeForm = new FormData();
  exeForm.append('file', new Blob(['MZfake'], { type: 'application/octet-stream' }), 'malware.exe');
  const exeRes = await fetch(`${BASE_URL}/api/datasets/upload`, {
    method: 'POST',
    headers: baseHeaders,
    body: exeForm,
  });
  assert.equal(exeRes.status, 400);
  const exeBody = (await exeRes.json()) as { error?: string };
  assert.match(String(exeBody.error || ''), /CSV, XLSX ou XLS/i);

  // Upload com extensão .xlsx mas magic bytes inválidos
  const fakeXlsxForm = new FormData();
  fakeXlsxForm.append(
    'file',
    new Blob(['texto-nao-zip'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    'falso.xlsx'
  );
  const fakeXlsxRes = await fetch(`${BASE_URL}/api/datasets/upload`, {
    method: 'POST',
    headers: baseHeaders,
    body: fakeXlsxForm,
  });
  assert.equal(fakeXlsxRes.status, 400);

  // Path traversal em GET /api/datasets/:id
  const travRes = await fetch(`${BASE_URL}/api/datasets/..%2F..%2Fetc%2Fpasswd`, {
    headers: baseHeaders,
  });
  assert.ok(travRes.status === 400 || travRes.status === 404, `status inesperado: ${travRes.status}`);
});

test('perfil e configuração de provedores de IA: lista 4 provedores sem vazar segredos e bloqueia apiKey via PATCH', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = { ...CSRF_HEADERS, ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...(cookie ? { Cookie: cookie } : {}) };

  const provRes = await fetch(`${BASE_URL}/api/ai/providers`, { headers: baseHeaders });
  assert.equal(provRes.status, 200);
  const provBody = (await provRes.json()) as {
    ok?: boolean;
    providers?: Array<{ id: string; apiKey?: string }>;
  };
  assert.equal(provBody.ok, true);
  assert.ok(Array.isArray(provBody.providers));
  const ids = provBody.providers.map((p) => p.id).sort();
  assert.deepEqual(ids, ['claude', 'deepseek', 'gemini', 'openai']);
  for (const p of provBody.providers) {
    assert.equal('apiKey' in p, false, `provedor ${p.id} não pode expor apiKey`);
  }

  // Mutação global sem autenticação de administrador deve ser bloqueada (401)
  const patchRes = await fetch(`${BASE_URL}/api/ai/providers/gemini`, {
    method: 'PATCH',
    headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: 'AIzaSyFakeKey' }),
  });
  assert.equal(patchRes.status, 401);

  // Endpoints de status/perfil/capacidades/uso respondem 200
  for (const ep of ['/api/ai/config', '/api/ai/capabilities', '/api/ai/usage', '/api/ai/status']) {
    const r = await fetch(`${BASE_URL}${ep}`, { headers: baseHeaders });
    assert.equal(r.status, 200, `${ep} deve retornar 200`);
  }
});

test('chat e orquestrador multiagente: ciclo de sessão, validações e seleção de provedor inválido', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = {
    ...CSRF_HEADERS,
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const statusRes = await fetch(`${BASE_URL}/api/chat/status`, { headers: baseHeaders });
  assert.equal(statusRes.status, 200);

  const createRes = await fetch(`${BASE_URL}/api/chat/sessions`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ title: 'Sessão Teste Fase 0' }),
  });
  assert.ok(createRes.status === 200 || createRes.status === 201, `status inesperado: ${createRes.status}`);
  const created = (await createRes.json()) as { ok?: boolean; session?: { id: string } };
  assert.equal(created.ok, true);
  const createdId = created.session?.id;
  assert.ok(createdId, 'sessão criada deve possuir id');

  const listRes = await fetch(`${BASE_URL}/api/chat/sessions`, { headers: baseHeaders });
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as { sessions?: Array<{ id: string }> };
  assert.ok(listBody.sessions?.some((s) => s.id === createdId));

  // Chat legado com mensagem vazia
  const emptyChatRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ sessionId: createdId, message: '' }),
  });
  assert.equal(emptyChatRes.status, 400);

  // Orquestrador com pergunta vazia
  const emptyAgentRes = await fetch(`${BASE_URL}/api/agents/run`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ question: '   ' }),
  });
  assert.equal(emptyAgentRes.status, 400);

  // Orquestrador com provedor inválido
  const badProviderRes = await fetch(`${BASE_URL}/api/agents/run`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ question: 'Qual o total de vendas?', provider: 'provedor_inexistente' }),
  });
  assert.equal(badProviderRes.status, 400);

  const tracesRes = await fetch(`${BASE_URL}/api/agents/traces`, { headers: baseHeaders });
  assert.equal(tracesRes.status, 200);

  // Limpeza da sessão de teste
  const delRes = await fetch(`${BASE_URL}/api/chat/sessions/${createdId}`, {
    method: 'DELETE',
    headers: baseHeaders,
  });
  assert.equal(delRes.status, 200);
});

test('SQL e conexões de banco: listagem, histórico e validações de entrada', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = {
    ...CSRF_HEADERS,
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const connListRes = await fetch(`${BASE_URL}/api/db/connections`, { headers: baseHeaders });
  assert.equal(connListRes.status, 200);

  const badConnRes = await fetch(`${BASE_URL}/api/db/connections`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ name: 'Inválida', uri: 'mysql://user:pass@host/db' }),
  });
  assert.equal(badConnRes.status, 400);

  const emptySqlRes = await fetch(`${BASE_URL}/api/db/sql/execute`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ sourceType: 'dataset', sourceId: 'ds_inexistente', query: '   ' }),
  });
  assert.equal(emptySqlRes.status, 400);

  const missingDatasetSqlRes = await fetch(`${BASE_URL}/api/db/sql/execute`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ sourceType: 'dataset', sourceId: 'ds_inexistente', query: 'SELECT 1' }),
  });
  assert.ok(missingDatasetSqlRes.status === 400 || missingDatasetSqlRes.status === 404);

  const histRes = await fetch(`${BASE_URL}/api/db/sql/history`, { headers: baseHeaders });
  assert.equal(histRes.status, 200);
});

test('Python sandbox: valida código vazio e lista histórico', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = {
    ...CSRF_HEADERS,
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const emptyPyRes = await fetch(`${BASE_URL}/api/python/execute`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ code: '   ' }),
  });
  assert.equal(emptyPyRes.status, 400);

  const histRes = await fetch(`${BASE_URL}/api/python/history`, { headers: baseHeaders });
  assert.equal(histRes.status, 200);
});

test('BI: lista dashboards e valida dataset ausente em overview/chart', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = {
    ...CSRF_HEADERS,
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const dashRes = await fetch(`${BASE_URL}/api/bi/dashboards`, { headers: baseHeaders });
  assert.equal(dashRes.status, 200);

  const overviewRes = await fetch(`${BASE_URL}/api/bi/overview`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ datasetId: 'ds_inexistente' }),
  });
  assert.ok(overviewRes.status === 400 || overviewRes.status === 404);

  const chartRes = await fetch(`${BASE_URL}/api/bi/chart`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ datasetId: 'ds_inexistente', chartType: 'bar' }),
  });
  assert.ok(chartRes.status === 400 || chartRes.status === 404);
});

test('relatórios executivos: listagem, geração sem dataset e exportação inválida/inexistente', async () => {
  const { cookie, csrfToken } = await createIsolatedSessionCookie();
  const baseHeaders = {
    ...CSRF_HEADERS,
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const listRes = await fetch(`${BASE_URL}/api/reports`, { headers: baseHeaders });
  assert.equal(listRes.status, 200);

  const genRes = await fetch(`${BASE_URL}/api/reports/generate`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ datasetId: 'ds_inexistente' }),
  });
  assert.ok(genRes.status === 400 || genRes.status === 404);

  const badExportRes = await fetch(`${BASE_URL}/api/reports/..%2Fsegredo/export`, {
    headers: baseHeaders,
  });
  assert.ok(badExportRes.status === 400 || badExportRes.status === 404);

  const missingExportRes = await fetch(`${BASE_URL}/api/reports/report_inexistente/export`, {
    headers: baseHeaders,
  });
  assert.equal(missingExportRes.status, 404);
});

test('fallback 404 para rota /api desconhecida retorna JSON consistente', async () => {
  const res = await fetch(`${BASE_URL}/api/rota-que-nao-existe-fase0`);
  assert.equal(res.status, 404);
  const body = (await res.json()) as { ok?: boolean };
  assert.equal(body.ok, false);
});
