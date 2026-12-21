import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FileMetadataStore } from '../fileMetadataStore.ts';
import { LocalObjectStorage } from '../objectStorage.ts';
import { SessionMetadataCache } from '../sessionCache.ts';
import { migrateLegacySessionFiles } from '../legacyMigration.ts';
import { SessionFileSync } from '../sessionFileSync.ts';

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('FileMetadataStore faz CRUD, preserva createdAt e isola workspaces', async () => {
  const dir = tempDir('data-ai-meta-');
  const store = new FileMetadataStore(dir);
  assert.equal(await store.get('chats', 'c1'), null);

  const created = await store.set('chats', 'c1', { title: 'Primeira' });
  assert.equal(created.payload.title, 'Primeira');
  assert.equal(created.workspaceId, 'default');

  const updated = await store.set('chats', 'c1', { title: 'Atualizada' });
  assert.equal(updated.createdAt, created.createdAt);
  assert.ok(updated.updatedAt >= created.updatedAt);

  await store.set('chats', 'c2', { title: 'Outra' }, 'ws_b');
  assert.equal((await store.list('chats')).length, 1);
  assert.equal((await store.list('chats', 'ws_b')).length, 1);
  assert.equal(await store.get('chats', 'c2'), null);

  assert.equal(await store.delete('chats', 'c1'), true);
  assert.equal(await store.delete('chats', 'c1'), false);
  assert.equal((await store.healthCheck()).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('FileMetadataStore rejeita identificadores com path traversal', async () => {
  const dir = tempDir('data-ai-meta-');
  const store = new FileMetadataStore(dir);
  await assert.rejects(() => store.get('chats', '../segredo'));
  await assert.rejects(() => store.set('../x', 'c1', { a: 1 }));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('LocalObjectStorage grava, lê e remove objetos com segurança', async () => {
  const dir = tempDir('data-ai-obj-');
  const storage = new LocalObjectStorage(dir);
  assert.equal(await storage.get('a/b.txt'), null);
  await storage.put('a/b.txt', Buffer.from('conteúdo'));
  assert.equal((await storage.get('a/b.txt'))?.toString(), 'conteúdo');
  assert.equal(await storage.delete('a/b.txt'), true);
  assert.equal(await storage.delete('a/b.txt'), false);
  await assert.rejects(() => storage.put('../escape.txt', Buffer.from('x')));
  assert.equal((await storage.healthCheck()).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SessionMetadataCache hidrata, persiste e isola sessões', async () => {
  const dir = tempDir('data-ai-cache-');
  const store = new FileMetadataStore(dir);
  const cache1 = new SessionMetadataCache(store);
  await cache1.hydrate('sess_a');
  assert.deepEqual(cache1.get('sess_a', 'chats', []), []);
  cache1.set('sess_a', 'chats', [{ id: 'c1' }]);
  cache1.set('sess_a', 'traces', [{ id: 't1' }]);
  await cache1.flush('sess_a');

  const cache2 = new SessionMetadataCache(store);
  await cache2.hydrate('sess_a');
  assert.deepEqual(cache2.get('sess_a', 'chats', []), [{ id: 'c1' }]);
  assert.deepEqual(cache2.get('sess_a', 'traces', []), [{ id: 't1' }]);

  await cache2.hydrate('sess_b');
  assert.deepEqual(cache2.get('sess_b', 'chats', []), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('migrateLegacySessionFiles importa JSONs antigos sem sobrescrever', async () => {
  const dir = tempDir('data-ai-legacy-');
  const sessionsRoot = path.join(dir, 'sessions');
  const sessionDir = path.join(sessionsRoot, 'sess_legacy');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'chats.json'), JSON.stringify([{ id: 'antigo' }]));
  fs.writeFileSync(path.join(sessionDir, 'sql_history.json'), JSON.stringify([{ id: 'sql1' }]));

  const store = new FileMetadataStore(path.join(dir, 'metadata'));
  const result = await migrateLegacySessionFiles(store, sessionsRoot);
  assert.equal(result.records, 2);
  assert.deepEqual((await store.get('chats', 'sess_legacy'))?.payload, [{ id: 'antigo' }]);

  await store.set('chats', 'sess_legacy', [{ id: 'novo' }]);
  await migrateLegacySessionFiles(store, sessionsRoot);
  assert.deepEqual((await store.get('chats', 'sess_legacy'))?.payload, [{ id: 'novo' }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('LocalObjectStorage lista objetos por prefixo', async () => {
  const dir = tempDir('data-ai-list-');
  const storage = new LocalObjectStorage(dir);
  await storage.put('a/1.txt', Buffer.from('1'));
  await storage.put('a/b/2.txt', Buffer.from('2'));
  await storage.put('c/3.txt', Buffer.from('3'));
  assert.deepEqual(await storage.list('a'), ['a/1.txt', 'a/b/2.txt']);
  assert.equal((await storage.list()).length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SessionFileSync espelha, hidrata e remove arquivos da sessão', async () => {
  const work = tempDir('data-ai-sync-work-');
  const objectsRoot = tempDir('data-ai-sync-obj-');
  const dataRoot = path.join(work, 'sessions');
  const sessionDir = path.join(dataRoot, 'sess_1', 'ds_1');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'current.csv'), 'a,b\n1,2');
  fs.writeFileSync(path.join(sessionDir, 'metadata.json'), '{"id":"ds_1"}');

  const objects = new LocalObjectStorage(objectsRoot);
  await new SessionFileSync(objects, dataRoot).syncSession('sess_1');
  assert.equal((await objects.list('sess_1')).length, 2);

  fs.rmSync(path.join(dataRoot, 'sess_1'), { recursive: true, force: true });
  const sync2 = new SessionFileSync(objects, dataRoot);
  await sync2.hydrateSession('sess_1');
  assert.equal(fs.readFileSync(path.join(sessionDir, 'current.csv'), 'utf-8'), 'a,b\n1,2');

  fs.rmSync(path.join(sessionDir, 'metadata.json'));
  await sync2.syncSession('sess_1');
  assert.deepEqual(await objects.list('sess_1'), ['sess_1/ds_1/current.csv']);

  fs.rmSync(work, { recursive: true, force: true });
  fs.rmSync(objectsRoot, { recursive: true, force: true });
});
