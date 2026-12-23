#!/usr/bin/env node
/**
 * DATA AI AGENT — Teste automatizado de integração HTTP (API, sessão, CSRF, headers, fluxo ponta a ponta).
 * Uso: node scripts/smoke_api.mjs [http://127.0.0.1:3000]
 */

import assert from 'node:assert/strict';

const BASE = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const cookies = new Map();
let csrfToken = '';

function captureCookie(res) {
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of setCookie) {
    const pair = raw.split(';')[0];
    const name = pair.split('=')[0];
    cookies.set(name, pair);
    if (name === 'data_ai_csrf') {
      csrfToken = pair.slice('data_ai_csrf='.length);
    }
  }
}

async function req(path, opts = {}) {
  const headers = {
    ...(opts.skipCsrf
      ? {}
      : {
          'X-Requested-With': 'XMLHttpRequest',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        }),
    ...(cookies.size ? { Cookie: [...cookies.values()].join('; ') } : {}),
    ...(opts.headers || {}),
  };
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body,
  });
  captureCookie(res);
  return res;
}

async function main() {
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`PASS  ${name}`);
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
      console.error(`FAIL  ${name}: ${err.message}`);
    }
  };

  await check('Health & security headers', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(cookies.has('data_ai_sid'));
    assert.ok(cookies.has('data_ai_csrf'));
  });

  await check('CSRF blocks POST without header/origin', async () => {
    const res = await req('/api/chat/sessions', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Blocked' }),
    });
    assert.equal(res.status, 403);
  });

  await check('Path traversal blocked on dataset route', async () => {
    const res = await req('/api/datasets/..%2F..%2Fetc%2Fpasswd');
    assert.ok(res.status === 400 || res.status === 404, `Got ${res.status}`);
  });

  await check('Gemini status endpoints respond', async () => {
    const chatRes = await req('/api/chat/status');
    const agentsRes = await req('/api/agents/status');
    assert.equal(chatRes.status, 200);
    assert.equal(agentsRes.status, 200);
    const chatData = await chatRes.json();
    const agentsData = await agentsRes.json();
    assert.equal(typeof chatData.configured, 'boolean');
    assert.equal(typeof agentsData.configured, 'boolean');
    console.log(`      GEMINI configured=${chatData.configured} model=${chatData.model}`);
  });

  let datasetId = '';
  await check('Upload CSV real + listar + reperfilar', async () => {
    const csv = [
      'data;categoria;regiao;receita;quantidade',
      '2026-01-05;Software;Sudeste;1500.00;10',
      '2026-02-08;Serviços;Sul;900.00;6',
      '2026-03-11;Software;Sudeste;2200.00;14',
      '2026-04-15;Consultoria;Nordeste;1100.00;5',
      '2026-05-20;Software;Sul;1800.00;11',
      '2026-06-25;Serviços;Sudeste;19500.00;50',
    ].join('\n');
    const fd = new FormData();
    fd.append('file', new Blob([csv], { type: 'text/csv' }), 'smoke_vendas.csv');
    const res = await req('/api/datasets/upload', { method: 'POST', body: fd });
    assert.equal(res.status, 201, `Upload HTTP ${res.status}`);
    const data = await res.json();
    assert.equal(data.ok, true);
    datasetId = data.dataset.id;
    assert.equal(data.dataset.profile.rowCount, 6);

    const listRes = await req('/api/datasets');
    const listData = await listRes.json();
    assert.ok(listData.datasets.some((d) => d.id === datasetId));
  });

  await check('SQL real query + destructive block', async () => {
    const okRes = await req('/api/db/sql/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceType: 'dataset',
        sourceId: datasetId,
        sql: 'SELECT categoria, COUNT(*) AS total FROM smoke_vendas GROUP BY categoria',
      }),
    });
    const okData = await okRes.json();
    if (!okRes.ok) {
      // Fall back to checking dataset alias if sanitized differently
      const schemaRes = await req(`/api/db/schema?sourceType=dataset&sourceId=${encodeURIComponent(datasetId)}`);
      const schemaData = await schemaRes.json();
      assert.equal(schemaRes.status, 200);
      const tbl = schemaData.schema.tables[0].name;
      const retry = await req('/api/db/sql/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: 'dataset',
          sourceId: datasetId,
          sql: `SELECT categoria, COUNT(*) AS total FROM "${tbl}" GROUP BY categoria`,
        }),
      });
      assert.equal(retry.status, 200);
      const retryData = await retry.json();
      assert.equal(retryData.ok, true);
      assert.equal(retryData.result.rowCount, 3);
    } else {
      assert.equal(okData.ok, true);
      assert.equal(okData.result.rowCount, 3);
    }

    const badRes = await req('/api/db/sql/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceType: 'dataset',
        sourceId: datasetId,
        sql: 'DROP TABLE smoke_vendas',
      }),
    });
    assert.ok(badRes.status >= 400);
  });

  await check('Python sandbox real execute + block import os', async () => {
    const okRes = await req('/api/python/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Smoke Python',
        datasetId,
        code: "print(len(df))\nresult_metric('Linhas', len(df))",
      }),
    });
    assert.equal(okRes.status, 200);
    const okData = await okRes.json();
    assert.equal(okData.run.status, 'completed');
    assert.equal(okData.run.stdout.trim(), '6');

    const badRes = await req('/api/python/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Blocked Python',
        datasetId,
        code: 'import os\nprint(os.getcwd())',
      }),
    });
    const badData = await badRes.json();
    assert.equal(badData.run.status, 'blocked');
  });

  await check('BI overview + dynamic chart', async () => {
    const ovRes = await req('/api/bi/overview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasetId, filters: {} }),
    });
    assert.equal(ovRes.status, 200);
    const ovData = await ovRes.json();
    assert.equal(ovData.ok, true);

    const chRes = await req('/api/bi/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        datasetId,
        spec: { chartType: 'bar', xCol: 'categoria', yCol: 'receita', agg: 'sum' },
        filters: {},
      }),
    });
    assert.equal(chRes.status, 200);
    const chData = await chRes.json();
    assert.equal(chData.ok, true);

    const decRes = await req('/api/bi/decompose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        datasetId,
        config: {},
        filters: {},
        targetPeriod: '2026-06',
        comparisonPeriod: '2026-01',
      }),
    });
    assert.equal(decRes.status, 200);
    const decData = await decRes.json();
    assert.equal(decData.ok, true);
    assert.equal(decData.decomposition.closure.closes, true);

    const insRes = await req('/api/bi/insights', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasetId, config: {}, filters: {} }),
    });
    assert.equal(insRes.status, 200);
    const insData = await insRes.json();
    assert.equal(insData.ok, true);
    assert.ok(Array.isArray(insData.insights.insights));
    assert.ok(insData.insights.insights.length > 0);

    const scnRes = await req('/api/bi/scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        datasetId,
        config: { quantityCol: 'quantidade' },
        filters: {},
        scenarios: [{ type: 'price_change', pct: 10, elasticity: -1 }],
      }),
    });
    assert.equal(scnRes.status, 200);
    const scnData = await scnRes.json();
    assert.equal(scnData.ok, true);
    assert.ok(scnData.scenario.scenarios.some((s) => s.available));
  });

  let reportId = '';
  await check('Executive report generate + export PDF & XLSX', async () => {
    const genRes = await req('/api/reports/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        datasetId,
        title: 'Smoke Relatório Executivo',
        category: 'Auditoria',
        author: 'DATA AI AGENT',
        useAi: false,
      }),
    });
    assert.equal(genRes.status, 201);
    const genData = await genRes.json();
    assert.equal(genData.ok, true);
    reportId = genData.report.id;

    const pdfRes = await req(`/api/reports/${encodeURIComponent(reportId)}/export?format=pdf`);
    assert.equal(pdfRes.status, 200);
    const pdfBuf = new Uint8Array(await pdfRes.arrayBuffer());
    assert.equal(new TextDecoder().decode(pdfBuf.slice(0, 5)), '%PDF-');

    const xlsxRes = await req(`/api/reports/${encodeURIComponent(reportId)}/export?format=xlsx`);
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = new Uint8Array(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuf[0], 0x50); // P
    assert.equal(xlsxBuf[1], 0x4b); // K
  });

  await check('Cleanup test report and dataset', async () => {
    if (reportId) {
      const dr = await req(`/api/reports/${encodeURIComponent(reportId)}`, { method: 'DELETE' });
      assert.equal(dr.status, 200);
    }
    if (datasetId) {
      const dd = await req(`/api/datasets/${encodeURIComponent(datasetId)}`, { method: 'DELETE' });
      assert.equal(dd.status, 200);
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
