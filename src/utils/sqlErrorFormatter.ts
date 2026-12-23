const DEFAULT_SQL_ERROR_MESSAGE = 'Não foi possível executar a consulta SQL.';

interface SqlCaptureErrorRule {
  patterns: RegExp[];
  fallbackPattern?: RegExp;
  stripCaptureQuotes?: boolean;
  format: (captured: string) => string;
}

interface SqlStaticErrorRule {
  pattern: RegExp;
  message: string;
}

const SQL_CAPTURE_ERROR_RULES: readonly SqlCaptureErrorRule[] = [
  {
    // Tabela ou view inexistente
    patterns: [
      /(?:relation|table)\s+"([^"]+)"\s+does not exist/i,
      /no such table:\s*([a-zA-Z0-9_."'-]+)/i,
    ],
    fallbackPattern: /UndefinedTable/i,
    stripCaptureQuotes: true,
    format: (name) => {
      if (!name) {
        return 'A tabela informada não foi encontrada neste banco de dados. Verifique o nome e consulte o painel de esquema ao lado.';
      }
      const schemaTip = name.includes('.') ? '' : ` (ou informe o schema, como public.${name})`;
      return `A tabela "${name}" não foi encontrada neste banco de dados. Verifique se o nome está correto${schemaTip} e consulte o painel de esquema ao lado.`;
    },
  },
  {
    // Coluna inexistente
    patterns: [
      /column\s+(?:[a-zA-Z0-9_]+\.)?"?([^"\s]+)"?\s+does not exist/i,
      /no such column:\s*([a-zA-Z0-9_."'-]+)/i,
    ],
    fallbackPattern: /UndefinedColumn/i,
    stripCaptureQuotes: true,
    format: (col) =>
      col
        ? `A coluna "${col}" não existe na tabela consultada. Confira os nomes das colunas disponíveis no painel de esquema.`
        : 'Uma das colunas informadas não existe na tabela consultada. Confira o esquema disponível.',
  },
  {
    // Coluna ambígua
    patterns: [
      /column reference\s+"([^"]+)"\s+is ambiguous/i,
      /ambiguous column name:\s*([a-zA-Z0-9_."]+)/i,
    ],
    fallbackPattern: /AmbiguousColumn/i,
    stripCaptureQuotes: true,
    format: (col) =>
      `A coluna ${col ? `"${col}" ` : ''}existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna).`,
  },
  {
    // Erro de sintaxe
    patterns: [/syntax error at or near\s+"([^"]+)"/i],
    fallbackPattern: /SyntaxError|\bsyntax error\b/i,
    stripCaptureQuotes: false,
    format: (near) =>
      near
        ? `Erro de sintaxe SQL próximo a "${near}". Revise vírgulas, aspas, parênteses e palavras-chave.`
        : 'Há um erro de sintaxe na consulta SQL. Revise vírgulas, aspas, parênteses e palavras-chave.',
  },
];

const SQL_STATIC_ERROR_RULES: readonly SqlStaticErrorRule[] = [
  {
    pattern: /GroupingError|must appear in the GROUP BY clause/i,
    message:
      'As colunas selecionadas fora de funções de agregação (SUM, COUNT, AVG, MAX, MIN) precisam ser incluídas na cláusula GROUP BY.',
  },
  {
    pattern: /InsufficientPrivilege|permission denied/i,
    message:
      'Permissão insuficiente para acessar esta tabela ou executar esta operação no banco de dados.',
  },
  {
    pattern: /QueryCanceled|statement timeout|canceling statement/i,
    message:
      'A consulta excedeu o tempo limite permitido. Tente adicionar filtros (WHERE) ou reduzir o LIMIT.',
  },
  {
    pattern: /DivisionByZero|division by zero/i,
    message:
      'A consulta tentou realizar uma divisão por zero. Use NULLIF(divisor, 0) para proteger o cálculo.',
  },
  {
    pattern: /InvalidTextRepresentation|invalid input syntax for type/i,
    message:
      'Um valor informado não é compatível com o tipo de dado da coluna (por exemplo, texto em um campo numérico ou data inválida).',
  },
  {
    pattern: /UndefinedFunction|function .* does not exist/i,
    message:
      'A função SQL utilizada não existe ou foi chamada com tipos de argumento incompatíveis.',
  },
  {
    pattern: /password authentication failed|authentication failed/i,
    message:
      'Não foi possível autenticar no banco de dados. Confira o usuário e a senha da conexão.',
  },
  {
    pattern:
      /could not connect to server|connection refused|timeout expired|server closed the connection/i,
    message:
      'Não foi possível conectar ao servidor do banco de dados. Verifique o host, a porta e se o serviço está acessível.',
  },
  {
    pattern: /database .* does not exist/i,
    message:
      'O banco de dados informado não foi encontrado no servidor. Verifique o nome da base na configuração.',
  },
];

const TECHNICAL_TRACE_CLEANUP_RULES: readonly [RegExp, string][] = [
  [/(postgres(?:ql)?:\/\/[^:/@\s]+):([^@\s]+)@/gi, '$1:***@'],
  [/\[SQL:[\s\S]*?\]/gi, ''],
  [/\[parameters:[\s\S]*?\]/gi, ''],
  [/\(Background on this error at:\s*https?:\/\/[^)]+\)/gi, ''],
  [/^\([a-zA-Z0-9_.]+\)\s*/, ''],
  [/\s+/g, ' '],
];

function stripQuotes(value: string): string {
  return value.replace(/^["']|["']$/g, '');
}

function matchFirstCapture(raw: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match) return match[1] ?? '';
  }
  return null;
}

function cleanupTechnicalTrace(raw: string): string {
  return TECHNICAL_TRACE_CLEANUP_RULES.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    raw
  ).trim();
}

/**
 * Traduz mensagens técnicas do PostgreSQL, psycopg2, SQLAlchemy e SQLite
 * para avisos claros e elegantes em português do Brasil.
 */
export function formatFriendlySqlError(rawMessage: string): string {
  const raw = String(rawMessage ?? '').trim();
  if (!raw) return DEFAULT_SQL_ERROR_MESSAGE;

  for (const rule of SQL_CAPTURE_ERROR_RULES) {
    const matched = matchFirstCapture(raw, rule.patterns);
    if (matched !== null || rule.fallbackPattern?.test(raw)) {
      const value = matched ?? '';
      return rule.format(rule.stripCaptureQuotes ? stripQuotes(value) : value);
    }
  }

  for (const rule of SQL_STATIC_ERROR_RULES) {
    if (rule.pattern.test(raw)) return rule.message;
  }

  return cleanupTechnicalTrace(raw) || DEFAULT_SQL_ERROR_MESSAGE;
}
