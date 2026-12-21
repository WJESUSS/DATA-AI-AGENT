import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresMetadataStore } from '../postgresMetadataStore.ts';
import { runMigrations } from '../migrations.ts';

const databaseUrl = process.env.TEST_DATABASE_URL;
const sslEnabled = process.env.TEST_DATABASE_SSL === 'true';
const sslOptions = {
  ssl: sslEnabled,
  sslRejectUnauthorized: process.env.TEST_DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false',
};

test(
  'PostgresMetadataStore aplica migrações e faz CRUD isolado por workspace',
  { skip: !databaseUrl && 'Defina TEST_DATABASE_URL para rodar o teste de integração.' },
  async () => {
    const store = new PostgresMetadataStore(databaseUrl!, sslOptions);
    const namespace = `ns_${Date.now()}`;
    try {
      const health = await store.healthCheck();
      assert.equal(health.ok, true, health.detail);

      const first = await store.set(namespace, 'rec1', { valor: 10 });
      assert.equal(first.payload.valor, 10);
      const second = await store.set(namespace, 'rec1', { valor: 20 });
      assert.equal(second.createdAt, first.createdAt);
      assert.equal((await store.get<{ valor: number }>(namespace, 'rec1'))?.payload.valor, 20);

      await store.set(namespace, 'rec2', { valor: 30 }, 'ws_b');
      assert.equal((await store.list(namespace)).length, 1);
      assert.equal((await store.list(namespace, 'ws_b')).length, 1);
      assert.equal(await store.get(namespace, 'rec2'), null);

      assert.equal(await store.delete(namespace, 'rec1'), true);
      assert.equal(await store.delete(namespace, 'rec1'), false);
    } finally {
      await store.close();
    }
  }
);

test(
  'runMigrations é idempotente',
  { skip: !databaseUrl && 'Defina TEST_DATABASE_URL para rodar o teste de integração.' },
  async () => {
    const store = new PostgresMetadataStore(databaseUrl!, sslOptions);
    try {
      await store.healthCheck();
      // A segunda execução não deve reaplicar nenhuma migração.
      const pool = (store as unknown as { pool: { query: (sql: string) => Promise<unknown> } }).pool;
      const applied = await runMigrations(pool as never);
      assert.deepEqual(applied, []);
    } finally {
      await store.close();
    }
  }
);
