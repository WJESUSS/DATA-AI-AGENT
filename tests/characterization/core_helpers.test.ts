import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { formatFriendlySqlError } from '../../src/utils/sqlErrorFormatter.ts';
import {
  encryptCredentials,
  decryptCredentials,
  toPublicConnection,
  parseConnectionUri,
  readConnectionsFile,
  writeConnectionsFile,
  readSqlHistoryFile,
  writeSqlHistoryFile,
  type StoredDbConnection,
  type StoredSqlHistoryEntry,
} from '../../server/dbStore.ts';

test('sqlErrorFormatter: traduz UndefinedTable com exemplo real de psycopg2/SQLAlchemy', () => {
  const raw =
    '(psycopg2.errors.UndefinedTable) relation "membro" does not exist\nLINE 2: FROM membro\n^\n[SQL: SELECT * FROM membro]\n(Background on this error at: https://sqlalche.me/e/14/f405)';
  const formatted = formatFriendlySqlError(raw);
  assert.match(formatted, /tabela "membro" não foi encontrada/i);
  assert.match(formatted, /public\.membro/i);
  assert.doesNotMatch(formatted, /sqlalche\.me/i);
  assert.doesNotMatch(formatted, /\[SQL:/i);
  assert.doesNotMatch(formatted, /psycopg2/i);
});

test('sqlErrorFormatter: traduz tabela inexistente já com schema (SQLite e PostgreSQL)', () => {
  const pg = formatFriendlySqlError('relation "analytics.vendas" does not exist');
  assert.match(pg, /analytics\.vendas/);
  assert.doesNotMatch(pg, /public\.analytics\.vendas/);

  const sqlite = formatFriendlySqlError('no such table: clientes');
  assert.match(sqlite, /tabela "clientes" não foi encontrada/i);
});

test('sqlErrorFormatter: traduz erros de coluna, sintaxe, agrupamento, permissão e timeout', () => {
  assert.match(
    formatFriendlySqlError('column "cpf" does not exist'),
    /coluna "cpf" não existe/i
  );
  assert.match(
    formatFriendlySqlError('column reference "id" is ambiguous'),
    /coluna "id" existe em mais de uma tabela/i
  );
  assert.match(
    formatFriendlySqlError('syntax error at or near "FORM"'),
    /Erro de sintaxe SQL próximo a "FORM"/i
  );
  assert.match(
    formatFriendlySqlError('GroupingError: column "nome" must appear in the GROUP BY clause'),
    /GROUP BY/i
  );
  assert.match(
    formatFriendlySqlError('InsufficientPrivilege: permission denied for table folha'),
    /Permissão insuficiente/i
  );
  assert.match(
    formatFriendlySqlError('QueryCanceled: canceling statement due to statement timeout'),
    /tempo limite/i
  );
  assert.match(
    formatFriendlySqlError('DivisionByZero: division by zero'),
    /NULLIF/i
  );
  assert.match(
    formatFriendlySqlError('InvalidTextRepresentation: invalid input syntax for type integer: "abc"'),
    /não é compatível com o tipo de dado/i
  );
  assert.match(
    formatFriendlySqlError('UndefinedFunction: function foo(text) does not exist'),
    /função SQL utilizada não existe/i
  );
});

test('sqlErrorFormatter: traduz falhas de autenticação/conexão e mascara senha em URI genérica', () => {
  assert.match(
    formatFriendlySqlError('password authentication failed for user "admin"'),
    /autenticar no banco de dados/i
  );
  assert.match(
    formatFriendlySqlError('could not connect to server: connection refused'),
    /conectar ao servidor/i
  );
  assert.match(
    formatFriendlySqlError('database "inexistente" does not exist'),
    /banco de dados informado não foi encontrado/i
  );
  const masked = formatFriendlySqlError(
    '(OperationalError) falha em postgresql://app_user:MinhaSenhaSecreta@db.host:5432/prod [SQL: SELECT 1] [parameters: {}] (Background on this error at: https://sqlalche.me/e/14/e3q8)'
  );
  assert.doesNotMatch(masked, /MinhaSenhaSecreta/);
  assert.match(masked, /postgresql:\/\/app_user:\*\*\*@db\.host:5432\/prod/);
  assert.doesNotMatch(masked, /\[SQL:/i);
  assert.doesNotMatch(masked, /\[parameters:/i);
  assert.doesNotMatch(masked, /sqlalche\.me/i);
});

test('sqlErrorFormatter: mensagem vazia retorna fallback elegante', () => {
  assert.equal(formatFriendlySqlError('   '), 'Não foi possível executar a consulta SQL.');
});

test('dbStore: encryptCredentials e decryptCredentials fazem round-trip AES-256-GCM e detectam adulteração', () => {
  const secret = 'test-secret-phase0-only';
  const creds = { username: 'analista', password: 'super-secret-password!' };
  const blob = encryptCredentials(creds, secret);
  assert.equal(blob.split('.').length, 3);
  assert.doesNotMatch(blob, /super-secret-password!/);

  const restored = decryptCredentials(blob, secret);
  assert.deepEqual(restored, creds);

  // Chave errada deve falhar
  assert.throws(() => decryptCredentials(blob, 'wrong-secret'));

  // Formato inválido deve falhar
  assert.throws(() => decryptCredentials('invalido', secret), /formato inválido/i);

  // Adulteração do ciphertext deve falhar pela tag GCM
  const [iv, tag, enc] = blob.split('.');
  const tamperedEnc = Buffer.from(enc, 'base64');
  tamperedEnc[0] = tamperedEnc[0] ^ 0xff;
  assert.throws(() => decryptCredentials(`${iv}.${tag}.${tamperedEnc.toString('base64')}`, secret));
});

test('dbStore: toPublicConnection remove encryptedCredentials e preserva metadados', () => {
  const stored: StoredDbConnection = {
    id: 'conn_1',
    sessionId: 'sess_1',
    name: 'Banco Analítico',
    engine: 'postgresql',
    host: 'db.exemplo.com',
    port: 5432,
    database: 'analytics',
    schema: 'public',
    sslMode: 'require',
    encryptedCredentials: 'iv.tag.cipher',
    status: 'connected',
    allowedTables: ['vendas'],
    permissions: {
      role: 'analyst',
      allowOnlySelect: true,
      maxRows: 500,
      timeoutSec: 15,
      allowAiAccess: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const pub = toPublicConnection(stored);
  assert.equal(pub.hasCredentials, true);
  assert.equal('encryptedCredentials' in pub, false);
  assert.equal(pub.host, 'db.exemplo.com');
  assert.deepEqual(pub.allowedTables, ['vendas']);
});

test('dbStore: parseConnectionUri reconhece postgresql, postgres://, Supabase e rejeita inválidos', () => {
  const pg = parseConnectionUri('postgres://user1:p%40ss@db.internal:6543/vendas?sslmode=verify-full');
  assert.equal(pg.engine, 'postgresql');
  assert.equal(pg.host, 'db.internal');
  assert.equal(pg.port, 6543);
  assert.equal(pg.database, 'vendas');
  assert.equal(pg.username, 'user1');
  assert.equal(pg.password, 'p@ss');
  assert.equal(pg.sslMode, 'verify-full');

  const supa = parseConnectionUri('postgresql://postgres:secret@aws-0-sa-east-1.pooler.supabase.com:5432/postgres');
  assert.equal(supa.engine, 'supabase');
  assert.equal(supa.sslMode, 'require');

  assert.throws(() => parseConnectionUri('mysql://u:p@host:3306/db'), /URI inválida/i);
  assert.throws(() => parseConnectionUri('postgresql://host/db'), /host, banco de dados e usuário/i);
  assert.throws(() => parseConnectionUri('postgresql://user:pass@host/'), /host, banco de dados e usuário/i);
});

test('dbStore: leitura e escrita de conexões e histórico SQL em diretório temporário respeitam limites atuais', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-char-'));
  try {
    assert.deepEqual(readConnectionsFile(tmpDir), []);
    assert.deepEqual(readSqlHistoryFile(tmpDir), []);

    const sampleHistory: StoredSqlHistoryEntry[] = Array.from({ length: 55 }, (_, i) => ({
      id: `h_${i}`,
      title: `Query ${i}`,
      sourceType: 'dataset',
      sourceId: 'ds_1',
      sourceName: 'base.csv',
      dialect: 'sqlite',
      query: 'SELECT 1',
      columns: ['1'],
      rows: [[1]],
      rowCount: 1,
      executionMs: 5,
      executedAt: '2026-01-01T00:00:00.000Z',
      status: 'success',
    }));
    writeSqlHistoryFile(tmpDir, sampleHistory);
    assert.equal(readSqlHistoryFile(tmpDir).length, 50);

    const sampleConns: StoredDbConnection[] = Array.from({ length: 25 }, (_, i) => ({
      id: `c_${i}`,
      sessionId: 'sess_test',
      name: `Conn ${i}`,
      engine: 'postgresql',
      host: 'localhost',
      port: 5432,
      database: 'db',
      schema: 'public',
      sslMode: 'require',
      encryptedCredentials: 'a.b.c',
      status: 'pending',
      allowedTables: [],
      permissions: {
        role: 'analyst',
        allowOnlySelect: true,
        maxRows: 500,
        timeoutSec: 15,
        allowAiAccess: false,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    writeConnectionsFile(tmpDir, sampleConns);
    assert.equal(readConnectionsFile(tmpDir).length, 20);

    // Arquivo corrompido deve degradar para array vazio
    fs.writeFileSync(path.join(tmpDir, 'sql_history.json'), '{broken json', 'utf-8');
    assert.deepEqual(readSqlHistoryFile(tmpDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
