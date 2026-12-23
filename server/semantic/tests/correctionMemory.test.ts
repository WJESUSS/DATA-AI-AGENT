import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CorrectionMemory,
  questionSimilarities,
  sanitizeCorrectionInput,
} from '../correctionMemory.ts';
import { MemoryMetadataStore } from './memoryMetadataStore.ts';

const validation = {
  datasetName: 'vendas',
  columns: ['receita', 'regiao'],
  rowCount: 10,
  executedAt: new Date().toISOString(),
};

test('correctionMemory: ciclo pendente → aprovado/rejeitado preservando histórico', async () => {
  const memory = new CorrectionMemory(new MemoryMetadataStore());
  const created = await memory.submit(
    { question: 'Receita por região?', correctedSql: 'SELECT regiao, SUM(receita) FROM dados GROUP BY regiao' },
    'session:test',
    validation
  );
  assert.equal(created.status, 'pending');

  const approved = await memory.review(created.id, 'approved', 'session:test', 'ok');
  assert.equal(approved.status, 'approved');
  assert.equal(approved.reviewedBy, 'session:test');
  assert.ok(approved.reviewedAt);

  const second = await memory.submit(
    { question: 'Contagem de clientes?', correctedSql: 'SELECT COUNT(*) FROM dados' },
    'session:test'
  );
  const rejected = await memory.review(second.id, 'rejected', 'session:test', 'filtro ausente');
  assert.equal(rejected.status, 'rejected');
  assert.equal((await memory.get(second.id))?.reviewNote, 'filtro ausente');
  assert.equal((await memory.list('approved')).length, 1);
  assert.equal((await memory.list('rejected')).length, 1);
});

test('correctionMemory: similaridade determinística usa apenas exemplos aprovados', async () => {
  const memory = new CorrectionMemory(new MemoryMetadataStore());
  const revenue = await memory.submit(
    { question: 'Qual foi a receita total por região em 2025?', correctedSql: 'SELECT regiao, SUM(receita) FROM dados GROUP BY regiao' },
    'session:test'
  );
  const clients = await memory.submit(
    { question: 'Quantos clientes novos entraram no último mês?', correctedSql: 'SELECT COUNT(*) FROM dados WHERE novo = 1' },
    'session:test'
  );
  const pending = await memory.submit(
    { question: 'Receita por região em 2025', correctedSql: 'SELECT 1' },
    'session:test'
  );

  assert.equal((await memory.findSimilar('receita por região em 2025')).length, 0, 'nada aprovado ainda');

  await memory.review(revenue.id, 'approved', 'session:test');
  await memory.review(clients.id, 'approved', 'session:test');

  const matches = await memory.findSimilar('qual a receita por região em 2025?');
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].id, revenue.id);
  assert.ok(matches[0].score >= 0.15);
  assert.ok(!matches.some((m) => m.id === pending.id), 'pendente não deve ser recuperada');

  const second = await memory.findSimilar('clientes novos no mês passado');
  assert.equal(second[0].id, clients.id);

  const scores = questionSimilarities('receita por região', [
    'Qual foi a receita total por região em 2025?',
    'Quantos clientes novos entraram no último mês?',
  ]);
  assert.ok(scores[0] > scores[1], 'exemplo mais próximo deve pontuar mais');
  assert.deepEqual(
    scores,
    questionSimilarities('receita por região', [
      'Qual foi a receita total por região em 2025?',
      'Quantos clientes novos entraram no último mês?',
    ]),
    'cálculo deve ser determinístico'
  );
});

test('correctionMemory: isolamento entre workspaces e exportação só de aprovados', async () => {
  const backend = new MemoryMetadataStore();
  const wsA = new CorrectionMemory(backend, 'ws_a');
  const wsB = new CorrectionMemory(backend, 'ws_b');

  const created = await wsA.submit({ question: 'Receita?', correctedSql: 'SELECT SUM(receita) FROM dados' }, 'session:a');
  await wsA.review(created.id, 'approved', 'session:a');

  assert.equal((await wsA.list()).length, 1);
  assert.equal((await wsB.list()).length, 0);
  assert.equal(await wsB.get(created.id), null);
  assert.equal((await wsB.findSimilar('receita')).length, 0, 'exemplo não pode vazar entre workspaces');

  const exported = await wsA.exportApproved();
  assert.equal(exported.length, 1);
  assert.equal(exported[0].question, 'Receita?');
  assert.equal((await wsB.exportApproved()).length, 0);
});

test('correctionMemory: submissão duplicada não cria registro novo e sanitização valida campos', async () => {
  const memory = new CorrectionMemory(new MemoryMetadataStore());
  const first = await memory.submit({ question: 'Receita?', correctedSql: 'SELECT 1' }, 'session:test');
  const again = await memory.submit({ question: ' receita? ', correctedSql: 'SELECT 1' }, 'session:test');
  assert.equal(first.id, again.id);

  assert.throws(() => sanitizeCorrectionInput({ correctedSql: 'SELECT 1' }), /pergunta/i);
  assert.throws(() => sanitizeCorrectionInput({ question: 'x' }), /SQL corrigido/i);
  const clean = sanitizeCorrectionInput({
    question: '  Receita?  ',
    correctedSql: '  SELECT 1  ',
    schemaColumns: ['a', 3, 'b'],
    notes: 'nota',
  });
  assert.equal(clean.question, 'Receita?');
  assert.equal(clean.correctedSql, 'SELECT 1');
  assert.deepEqual(clean.schemaColumns, ['a', 'b']);
});
