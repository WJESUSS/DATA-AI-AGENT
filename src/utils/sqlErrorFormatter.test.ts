import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFriendlySqlError } from './sqlErrorFormatter.ts';

test('formatFriendlySqlError preserva mensagens para todos os cenários SQL', () => {
  assert.equal(formatFriendlySqlError(''), 'Não foi possível executar a consulta SQL.');
  assert.equal(formatFriendlySqlError('   '), 'Não foi possível executar a consulta SQL.');

  assert.equal(
    formatFriendlySqlError('relation "vendas" does not exist'),
    'A tabela "vendas" não foi encontrada neste banco de dados. Verifique se o nome está correto (ou informe o schema, como public.vendas) e consulte o painel de esquema ao lado.'
  );
  assert.equal(
    formatFriendlySqlError('relation "public.vendas" does not exist'),
    'A tabela "public.vendas" não foi encontrada neste banco de dados. Verifique se o nome está correto e consulte o painel de esquema ao lado.'
  );
  assert.equal(
    formatFriendlySqlError('no such table: clientes'),
    'A tabela "clientes" não foi encontrada neste banco de dados. Verifique se o nome está correto (ou informe o schema, como public.clientes) e consulte o painel de esquema ao lado.'
  );
  assert.equal(
    formatFriendlySqlError('UndefinedTable error'),
    'A tabela informada não foi encontrada neste banco de dados. Verifique o nome e consulte o painel de esquema ao lado.'
  );

  assert.equal(
    formatFriendlySqlError('column u.idade does not exist'),
    'A coluna "idade" não existe na tabela consultada. Confira os nomes das colunas disponíveis no painel de esquema.'
  );
  assert.equal(
    formatFriendlySqlError('no such column: "preco"'),
    'A coluna "preco" não existe na tabela consultada. Confira os nomes das colunas disponíveis no painel de esquema.'
  );
  assert.equal(
    formatFriendlySqlError('UndefinedColumn'),
    'Uma das colunas informadas não existe na tabela consultada. Confira o esquema disponível.'
  );

  assert.equal(
    formatFriendlySqlError('column reference "id" is ambiguous'),
    'A coluna "id" existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).'
  );
  assert.equal(
    formatFriendlySqlError('ambiguous column name: data'),
    'A coluna "data" existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).'
  );
  assert.equal(
    formatFriendlySqlError('AmbiguousColumn'),
    'A coluna existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).'
  );

  assert.equal(
    formatFriendlySqlError('syntax error at or near "FROMM"'),
    'Erro de sintaxe SQL próximo a "FROMM". Revise vírgulas, aspas, parênteses e palavras-chave.'
  );
  assert.equal(
    formatFriendlySqlError('SyntaxError: invalid syntax'),
    'Há um erro de sintaxe na consulta SQL. Revise vírgulas, aspas, parênteses e palavras-chave.'
  );

  assert.equal(
    formatFriendlySqlError('GroupingError: column must appear in the GROUP BY clause'),
    'As colunas selecionadas fora de funções de agregação (SUM, COUNT, AVG, MAX, MIN) precisam ser incluídas na cláusula GROUP BY.'
  );
  assert.equal(
    formatFriendlySqlError('InsufficientPrivilege: permission denied for table clientes'),
    'Permissão insuficiente para acessar esta tabela ou executar esta operação no banco de dados.'
  );
  assert.equal(
    formatFriendlySqlError('QueryCanceled: canceling statement due to statement timeout'),
    'A consulta excedeu o tempo limite permitido. Tente adicionar filtros (WHERE) ou reduzir o LIMIT.'
  );
  assert.equal(
    formatFriendlySqlError('DivisionByZero: division by zero'),
    'A consulta tentou realizar uma divisão por zero. Use NULLIF(divisor, 0) para proteger o cálculo.'
  );
  assert.equal(
    formatFriendlySqlError('InvalidTextRepresentation: invalid input syntax for type integer'),
    'Um valor informado não é compatível com o tipo de dado da coluna (por exemplo, texto em um campo numérico ou data inválida).'
  );
  assert.equal(
    formatFriendlySqlError('UndefinedFunction: function foo(integer) does not exist'),
    'A função SQL utilizada não existe ou foi chamada com tipos de argumento incompatíveis.'
  );
  assert.equal(
    formatFriendlySqlError('password authentication failed for user "admin"'),
    'Não foi possível autenticar no banco de dados. Confira o usuário e a senha da conexão.'
  );
  assert.equal(
    formatFriendlySqlError('could not connect to server: Connection refused'),
    'Não foi possível conectar ao servidor do banco de dados. Verifique o host, a porta e se o serviço está acessível.'
  );
  assert.equal(
    formatFriendlySqlError('FATAL: database "analytics" does not exist'),
    'O banco de dados informado não foi encontrado no servidor. Verifique o nome da base na configuração.'
  );
  assert.equal(
    formatFriendlySqlError(
      '(psycopg2.OperationalError) falha ao conectar postgresql://user:secret@host/db [SQL: SELECT 1] [parameters: {}] (Background on this error at: https://sqlalche.me/e/20/e3q8)'
    ),
    'falha ao conectar postgresql://user:***@host/db'
  );
  assert.equal(
    formatFriendlySqlError('[SQL: SELECT 1]'),
    'Não foi possível executar a consulta SQL.'
  );
});
