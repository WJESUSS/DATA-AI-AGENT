import test from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseObjectStorage } from '../objectStorage.ts';

interface Captured {
  url: string;
  method: string;
  headers: Headers;
  body?: BodyInit | null;
}

function fakeFetch(responder: (captured: Captured) => Response) {
  const calls: Captured[] = [];
  const impl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const captured: Captured = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: init?.body,
    };
    calls.push(captured);
    return responder(captured);
  };
  return { impl, calls };
}

const config = {
  url: 'https://projeto.supabase.co/',
  serviceRoleKey: 'service-role-test',
  bucket: 'bucket-test',
};

test('SupabaseObjectStorage envia PUT autenticado com x-upsert', async () => {
  const { impl, calls } = fakeFetch(() => new Response(null, { status: 200 }));
  const storage = new SupabaseObjectStorage(config, impl);
  await storage.put('sessions/s1/dados.csv', Buffer.from('a,b\n1,2'), 'text/csv');
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://projeto.supabase.co/storage/v1/object/bucket-test/sessions/s1/dados.csv'
  );
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.get('authorization'), 'Bearer service-role-test');
  assert.equal(calls[0].headers.get('x-upsert'), 'true');
  assert.equal(calls[0].headers.get('content-type'), 'text/csv');
});

test('SupabaseObjectStorage lê, trata 404 e remove objetos', async () => {
  const { impl } = fakeFetch((captured) => {
    if (captured.method === 'GET') {
      return captured.url.endsWith('ausente.txt')
        ? new Response('not found', { status: 404 })
        : new Response('conteúdo', { status: 200 });
    }
    return new Response(null, { status: 200 });
  });
  const storage = new SupabaseObjectStorage(config, impl);
  assert.equal((await storage.get('a/presente.txt'))?.toString(), 'conteúdo');
  assert.equal(await storage.get('a/ausente.txt'), null);
  assert.equal(await storage.delete('a/presente.txt'), true);
});

test('SupabaseObjectStorage valida a conexão do bucket real', async () => {
  const { impl } = fakeFetch(() => new Response('{}', { status: 200 }));
  const storage = new SupabaseObjectStorage(config, impl);
  const health = await storage.healthCheck();
  assert.equal(health.ok, true);
  assert.equal(health.backend, 'supabase_storage');
});

test('SupabaseObjectStorage rejeita chave com traversal', async () => {
  const { impl } = fakeFetch(() => new Response(null, { status: 200 }));
  const storage = new SupabaseObjectStorage(config, impl);
  await assert.rejects(() => storage.put('../x.txt', Buffer.from('x')));
});

test('SupabaseObjectStorage lista recursivamente pastas', async () => {
  const tree: Record<string, { name: string; id: string | null }[]> = {
    '': [{ name: 'sessions', id: null }],
    sessions: [{ name: 's1', id: null }],
    'sessions/s1': [
      { name: 'a.csv', id: 'x' },
      { name: 'b.json', id: 'y' },
    ],
  };
  const { impl } = fakeFetch((captured) => {
    const body = JSON.parse(String(captured.body ?? '{}')) as { prefix?: string };
    const folder = String(body.prefix ?? '').replace(/\/$/, '');
    return Response.json(tree[folder] ?? []);
  });
  const storage = new SupabaseObjectStorage(config, impl);
  assert.deepEqual(await storage.list('sessions'), [
    'sessions/s1/a.csv',
    'sessions/s1/b.json',
  ]);
});
