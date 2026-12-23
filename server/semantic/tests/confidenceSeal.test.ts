import test from 'node:test';
import assert from 'node:assert/strict';
import { computeConfidenceSeal } from '../confidenceSeal.ts';

test('confidenceSeal: resposta aprovada com dados reais e métrica oficial é verificada', () => {
  const seal = computeConfidenceSeal({
    analystApproved: true,
    rowsUsed: 12,
    officialMetricsUsed: [{ name: 'Receita líquida', version: 2 }],
    retryCount: 0,
    analystIssuesCount: 0,
  });
  assert.equal(seal.level, 'verified');
  assert.equal(seal.label, 'Verificada');
  assert.equal(seal.computedBy, 'deterministic_rules');
  assert.ok(seal.reasons.some((r) => /aprovou/i.test(r)));
  assert.ok(seal.reasons.some((r) => /12 linha/.test(r)));
  assert.ok(seal.reasons.some((r) => /Receita líquida \(v2\)/.test(r)));
});

test('confidenceSeal: reexecução, ressalvas do auditor e erros parciais rebaixam o nível', () => {
  const seal = computeConfidenceSeal({
    analystApproved: true,
    analystIssuesCount: 2,
    retryCount: 1,
    rowsUsed: 8,
    caveats: ['Filtro de período pode ter excluído registros.'],
  });
  assert.equal(seal.level, 'verified_with_caveats');
  assert.equal(seal.label, 'Verificada com ressalvas');
  assert.ok(seal.reasons.some((r) => /2 ressalva/.test(r)));
  assert.ok(seal.reasons.some((r) => /1 reexecução/.test(r)));
  assert.ok(seal.reasons.some((r) => /Filtro de período/.test(r)));
});

test('confidenceSeal: reprovação, pedido de retry, zero linhas e ausência de auditoria são não verificadas', () => {
  for (const facts of [
    { analystApproved: false, rowsUsed: 3 },
    { analystApproved: true, analystNeedsRetry: true, rowsUsed: 3 },
    { analystApproved: true, rowsUsed: 0 },
    { analystApproved: null, rowsUsed: 3 },
    { analystApproved: true, rowsUsed: 3, errorCount: 1 },
  ]) {
    const seal = computeConfidenceSeal(facts);
    assert.equal(seal.level, 'unverified', JSON.stringify(facts));
    assert.equal(seal.label, 'Não verificada');
  }
});

test('confidenceSeal: linhas não informadas geram ressalva, nunca aprovação silenciosa', () => {
  const seal = computeConfidenceSeal({ analystApproved: true, rowsUsed: null });
  assert.equal(seal.level, 'verified_with_caveats');
  assert.ok(seal.reasons.some((r) => /não informada/.test(r)));
});

test('confidenceSeal: cálculo é determinístico e reflete exatamente os fatos recebidos', () => {
  const facts = { analystApproved: true, rowsUsed: 4, correctionExamplesUsed: 2 };
  const a = computeConfidenceSeal(facts);
  const b = computeConfidenceSeal(facts);
  assert.deepEqual(a, b);
  assert.equal(a.facts.rowsUsed, 4);
  assert.ok(a.reasons.some((r) => /2 exemplo/.test(r)));
});
