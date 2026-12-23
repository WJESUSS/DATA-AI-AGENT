import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MetricDefinitionRecord,
  MetricStore,
  currentMetricVersion,
  sanitizeMetricInput,
} from '../metricStore.ts';
import { MemoryMetadataStore } from './memoryMetadataStore.ts';

const validation = {
  datasetName: 'vendas',
  tableName: 'vendas',
  columns: ['receita'],
  rowCount: 10,
  executedAt: new Date().toISOString(),
};

test('metricStore: cria, lista, versiona e arquiva sem perder histórico', async () => {
  const store = new MetricStore(new MemoryMetadataStore());
  const input = sanitizeMetricInput({
    name: 'Receita Líquida',
    formula: 'SELECT SUM(receita) AS valor FROM dados',
    aliases: ['receita liquida', 'faturamento'],
  });
  const created = await store.create(input, 'session:test', validation);
  assert.equal(created.currentVersion, 1);
  assert.equal(created.versions.length, 1);
  assert.equal(currentMetricVersion(created)?.formula, input.formula);

  const updated = await store.update(
    created.id,
    { ...input, formula: 'SELECT SUM(receita - desconto) AS valor FROM dados' },
    'session:test',
    validation
  );
  assert.equal(updated.currentVersion, 2);
  assert.equal(updated.versions.length, 2);
  assert.equal(updated.versions[0].formula, input.formula, 'versão antiga deve ser preservada');
  assert.match(currentMetricVersion(updated)?.formula || '', /desconto/);

  const listed = await store.list();
  assert.equal(listed.length, 1);

  await store.archive(created.id);
  assert.equal((await store.list()).length, 0, 'arquivada some da listagem padrão');
  assert.equal((await store.list(true)).length, 1, 'arquivada continua no histórico');
});

test('metricStore: rejeita nome ou alias duplicado no mesmo workspace', async () => {
  const store = new MetricStore(new MemoryMetadataStore());
  await store.create(
    sanitizeMetricInput({ name: 'Ticket Médio', formula: 'SELECT AVG(receita) FROM dados', aliases: ['ticket'] }),
    'session:test',
    validation
  );
  await assert.rejects(
    store.create(sanitizeMetricInput({ name: 'ticket médio', formula: 'SELECT 1' }), 'session:test', validation),
    /Já existe uma métrica/
  );
  await assert.rejects(
    store.create(sanitizeMetricInput({ name: 'Outra', formula: 'SELECT 1', aliases: ['TICKET'] }), 'session:test', validation),
    /Já existe uma métrica/
  );
});

test('metricStore: isolamento entre workspaces', async () => {
  const backend = new MemoryMetadataStore();
  const wsA = new MetricStore(backend, 'ws_a');
  const wsB = new MetricStore(backend, 'ws_b');
  const created = await wsA.create(
    sanitizeMetricInput({ name: 'Margem', formula: 'SELECT 1' }),
    'session:a',
    validation
  );
  assert.equal((await wsA.list()).length, 1);
  assert.equal((await wsB.list()).length, 0);
  assert.equal(await wsB.get(created.id), null);
});

test('metricStore: matching por nome/alias respeita limites de palavra e acentos', async () => {
  const store = new MetricStore(new MemoryMetadataStore());
  const revenue = await store.create(
    sanitizeMetricInput({ name: 'Receita Líquida', formula: 'SELECT SUM(receita) FROM dados', aliases: ['faturamento'] }),
    'session:test',
    validation
  );
  await store.create(
    sanitizeMetricInput({ name: 'Churn', formula: 'SELECT 0.1', aliases: ['cancelamento'] }),
    'session:test',
    validation
  );

  const matches = await store.matches('Qual foi a RECEITA LIQUIDA no último mês?');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, revenue.id);
  assert.equal(matches[0].version, 1);

  const accented = await store.matches('Mostre o faturamento por região');
  assert.equal(accented.length, 1);
  assert.equal(accented[0].matchedTerm, 'faturamento');

  const partial = await store.matches('Existe receitado ou cancelamentos?');
  assert.equal(partial.length, 0, 'não deve casar dentro de outra palavra');
});

test('metricStore: sanitização exige nome e fórmula e limita campos', () => {
  assert.throws(() => sanitizeMetricInput({ formula: 'SELECT 1' }), /nome/);
  assert.throws(() => sanitizeMetricInput({ name: 'X' }), /fórmula/);
  const input = sanitizeMetricInput({
    name: '  Métrica  ',
    formula: '  SELECT 1  ',
    aliases: ['a', '', 3, 'b'],
    description: 'desc',
  });
  assert.equal(input.name, 'Métrica');
  assert.equal(input.formula, 'SELECT 1');
  assert.deepEqual(input.aliases, ['a', 'b']);
});

test('metricStore: registro bruto de outro workspace não vaza na leitura por id', async () => {
  const backend = new MemoryMetadataStore();
  const record: MetricDefinitionRecord = {
    id: 'met_shared',
    workspaceId: 'ws_other',
    name: 'Segredo',
    aliases: [],
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    currentVersion: 1,
    versions: [
      {
        name: 'Segredo',
        formula: 'SELECT 1',
        version: 1,
        createdAt: new Date().toISOString(),
        createdBy: 'x',
      },
    ],
  };
  await backend.set('metric_definitions', record.id, record, 'ws_other');
  const store = new MetricStore(backend, 'ws_default');
  assert.equal(await store.get('met_shared'), null);
  assert.equal((await store.list(true)).length, 0);
});
