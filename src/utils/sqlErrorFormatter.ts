/**
 * Traduz mensagens técnicas do PostgreSQL, psycopg2, SQLAlchemy e SQLite
 * para avisos claros e elegantes em português do Brasil.
 */
export function formatFriendlySqlError(rawMessage: string): string {
  const raw = String(rawMessage ?? '').trim();
  if (!raw) {
    return 'Não foi possível executar a consulta SQL.';
  }

  // Tabela ou view inexistente
  const tableMatch =
    raw.match(/(?:relation|table)\s+"([^"]+)"\s+does not exist/i) ||
    raw.match(/no such table:\s*([a-zA-Z0-9_."'-]+)/i);
  if (tableMatch || /UndefinedTable/i.test(raw)) {
    const name = tableMatch?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    if (name) {
      const schemaTip = name.includes('.') ? '' : ` (ou informe o schema, como public.${name})`;
      return `A tabela "${name}" não foi encontrada neste banco de dados. Verifique se o nome está correto${schemaTip} e consulte o painel de esquema ao lado.`;
    }
    return 'A tabela informada não foi encontrada neste banco de dados. Verifique o nome e consulte o painel de esquema ao lado.';
  }

  // Coluna inexistente
  const colMatch =
    raw.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([^"\s]+)"?\s+does not exist/i) ||
    raw.match(/no such column:\s*([a-zA-Z0-9_."'-]+)/i);
  if (colMatch || /UndefinedColumn/i.test(raw)) {
    const col = colMatch?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    if (col) {
      return `A coluna "${col}" não existe na tabela consultada. Confira os nomes das colunas disponíveis no painel de esquema.`;
    }
    return 'Uma das colunas informadas não existe na tabela consultada. Confira o esquema disponível.';
  }

  // Coluna ambígua
  const ambMatch =
    raw.match(/column reference\s+"([^"]+)"\s+is ambiguous/i) ||
    raw.match(/ambiguous column name:\s*([a-zA-Z0-9_."]+)/i);
  if (ambMatch || /AmbiguousColumn/i.test(raw)) {
    const col = ambMatch?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    return `A coluna ${col ? `"${col}" ` : ''}existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).`;
  }

  // Erro de sintaxe
  const synMatch = raw.match(/syntax error at or near\s+"([^"]+)"/i);
  if (synMatch || /SyntaxError/i.test(raw) || /\bsyntax error\b/i.test(raw)) {
    if (synMatch?.[1]) {
      return `Erro de sintaxe SQL próximo a "${synMatch[1]}". Revise vírgulas, aspas, parênteses e palavras-chave.`;
    }
    return 'Há um erro de sintaxe na consulta SQL. Revise vírgulas, aspas, parênteses e palavras-chave.';
  }

  // GROUP BY
  if (/GroupingError|must appear in the GROUP BY clause/i.test(raw)) {
    return 'As colunas selecionadas fora de funções de agregação (SUM, COUNT, AVG, MAX, MIN) precisam ser incluídas na cláusula GROUP BY.';
  }

  // Permissão
  if (/InsufficientPrivilege|permission denied/i.test(raw)) {
    return 'Permissão insuficiente para acessar esta tabela ou executar esta operação no banco de dados.';
  }

  // Timeout
  if (/QueryCanceled|statement timeout|canceling statement/i.test(raw)) {
    return 'A consulta excedeu o tempo limite permitido. Tente adicionar filtros (WHERE) ou reduzir o LIMIT.';
  }

  // Divisão por zero
  if (/DivisionByZero|division by zero/i.test(raw)) {
    return 'A consulta tentou realizar uma divisão por zero. Use NULLIF(divisor, 0) para proteger o cálculo.';
  }

  // Tipo inválido
  if (/InvalidTextRepresentation|invalid input syntax for type/i.test(raw)) {
    return 'Um valor informado não é compatível com o tipo de dado da coluna (por exemplo, texto em um campo numérico ou data inválida).';
  }

  // Função inexistente
  if (/UndefinedFunction|function .* does not exist/i.test(raw)) {
    return 'A função SQL utilizada não existe ou foi chamada com tipos de argumento incompatíveis.';
  }

  // Autenticação / conexão
  if (/password authentication failed|authentication failed/i.test(raw)) {
    return 'Não foi possível autenticar no banco de dados. Confira o usuário e a senha da conexão.';
  }
  if (/could not connect to server|connection refused|timeout expired|server closed the connection/i.test(raw)) {
    return 'Não foi possível conectar ao servidor do banco de dados. Verifique o host, a porta e se o serviço está acessível.';
  }
  if (/database .* does not exist/i.test(raw)) {
    return 'O banco de dados informado não foi encontrado no servidor. Verifique o nome da base na configuração.';
  }

  // Limpeza genérica: remove traces técnicos, [SQL: ...] e links sqlalche.me
  const cleaned = raw
    .replace(/(postgres(?:ql)?:\/\/[^:/@\s]+):([^@\s]+)@/gi, '$1:***@')
    .replace(/\[SQL:[\s\S]*?\]/gi, '')
    .replace(/\[parameters:[\s\S]*?\]/gi, '')
    .replace(/\(Background on this error at:\s*https?:\/\/[^)]+\)/gi, '')
    .replace(/^\([a-zA-Z0-9_.]+\)\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || 'Não foi possível executar a consulta SQL.';
}
