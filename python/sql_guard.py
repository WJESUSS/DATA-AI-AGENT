#!/usr/bin/env python3
"""
Validador e lexer SQL unificado (100% stdlib — compartilhado entre db_engine.py e sql_engine.py).
- Remove comentários de linha (--), comentários de bloco aninhados (/* /* */ */),
  literais single-quoted ('...', E'...') e dollar-quoted PostgreSQL ($$...$$, $tag$...$tag$).
- Distingue identificadores entre aspas ("delete") e literais ('delete') de palavras-chave reais.
- Extrai TODAS as tabelas referenciadas, incluindo joins implícitos por vírgula (FROM a, b),
  ONLY public.tabela, joins explícitos e CTEs (WITH / WITH RECURSIVE).
"""

import re
from typing import Any, Dict, List, Optional, Set, Tuple

READONLY_FORBIDDEN_KEYWORDS: Set[str] = {
    "DROP",
    "DELETE",
    "UPDATE",
    "INSERT",
    "ALTER",
    "CREATE",
    "TRUNCATE",
    "REPLACE",
    "ATTACH",
    "DETACH",
    "PRAGMA",
    "VACUUM",
    "REINDEX",
    "LOAD_EXTENSION",
    "GRANT",
    "REVOKE",
    "COPY",
    "CALL",
    "EXECUTE",
    "EXEC",
    "PREPARE",
    "DEALLOCATE",
    "LOCK",
    "UNLOCK",
    "MERGE",
    "UPSERT",
    "COMMENT",
    "ANALYZE",
    "EXPLAIN_ANALYZE_WRITE",  # placeholder interno
    "INTO",
}

DANGEROUS_FUNCTIONS: Set[str] = {
    "PG_SLEEP",
    "PG_TERMINATE_BACKEND",
    "PG_CANCEL_BACKEND",
    "PG_READ_FILE",
    "PG_READ_BINARY_FILE",
    "PG_WRITE_FILE",
    "PG_LS_DIR",
    "LO_IMPORT",
    "LO_EXPORT",
    "LOAD_EXTENSION",
    "DBLINK",
    "DBLINK_EXEC",
    "SET_CONFIG",
    "CURRENT_SETTING",
    "PG_ADVISORY_LOCK",
    "PG_NOTIFY",
}

ALWAYS_BLOCKED_PHRASES = (
    ("DROP", "DATABASE"),
    ("DROP", "SCHEMA"),
    ("ALTER", "SYSTEM"),
    ("SET", "ROLE"),
    ("RESET", "ROLE"),
)

ALWAYS_BLOCKED_KEYWORDS: Set[str] = {
    "ATTACH",
    "DETACH",
    "LOAD_EXTENSION",
    "GRANT",
    "REVOKE",
    "PG_TERMINATE_BACKEND",
    "PG_READ_FILE",
    "PG_READ_BINARY_FILE",
    "PG_WRITE_FILE",
    "LO_IMPORT",
    "LO_EXPORT",
}

CLAUSE_STOP_KEYWORDS: Set[str] = {
    "WHERE",
    "GROUP",
    "HAVING",
    "ORDER",
    "LIMIT",
    "OFFSET",
    "FETCH",
    "UNION",
    "INTERSECT",
    "EXCEPT",
    "SET",
    "INTO",
    "VALUES",
    "ON",
    "USING",
    "WINDOW",
    "FOR",
    "RETURNING",
    "QUALIFY",
    "WHEN",
    "THEN",
    "ELSE",
    "END",
}

JOIN_MODIFIERS: Set[str] = {
    "INNER",
    "LEFT",
    "RIGHT",
    "FULL",
    "OUTER",
    "CROSS",
    "NATURAL",
    "LATERAL",
    "ONLY",
}

SAFE_TABLE_FUNCTIONS: Set[str] = {
    "unnest",
    "generate_series",
    "generate_subscripts",
    "json_each",
    "json_each_text",
    "json_array_elements",
    "json_array_elements_text",
    "jsonb_each",
    "jsonb_each_text",
    "jsonb_array_elements",
    "jsonb_array_elements_text",
    "json_to_recordset",
    "jsonb_to_recordset",
    "string_to_table",
    "regexp_split_to_table",
    "lateral",
    "select",
    "values",
}

PARAM_RE = re.compile(r"(?<![:'\"\\]):([a-zA-Z_][a-zA-Z0-9_]*)")
DOLLAR_TAG_RE = re.compile(r"\$[a-zA-Z_][a-zA-Z0-9_]*\$|\$\$")


def strip_sql_comments_and_literals(sql: str) -> Tuple[str, str]:
    """
    Percorre a string SQL caractere a caractere (máquina de estados).
    Retorna:
      - no_comments: SQL sem comentários (preserva literais para execução real).
      - no_literals: SQL sem comentários E com todos os literais substituídos por ''.
    """
    n = len(sql)
    i = 0
    out_nc: List[str] = []
    out_nl: List[str] = []

    while i < n:
        ch = sql[i]

        # Comentário de linha --
        if ch == "-" and i + 1 < n and sql[i + 1] == "-":
            i += 2
            while i < n and sql[i] != "\n":
                i += 1
            out_nc.append(" ")
            out_nl.append(" ")
            continue

        # Comentário de bloco /* ... */ (suporta aninhamento PostgreSQL)
        if ch == "/" and i + 1 < n and sql[i + 1] == "*":
            depth = 1
            i += 2
            while i < n and depth > 0:
                if sql[i] == "/" and i + 1 < n and sql[i + 1] == "*":
                    depth += 1
                    i += 2
                elif sql[i] == "*" and i + 1 < n and sql[i + 1] == "/":
                    depth -= 1
                    i += 2
                else:
                    i += 1
            out_nc.append(" ")
            out_nl.append(" ")
            continue

        # String E'...' com escape por barra invertida (PostgreSQL)
        if ch in ("e", "E") and i + 1 < n and sql[i + 1] == "'":
            prev_ok = i == 0 or not (sql[i - 1].isalnum() or sql[i - 1] == "_")
            if prev_ok:
                start = i
                i += 2
                while i < n:
                    if sql[i] == "\\" and i + 1 < n:
                        i += 2
                        continue
                    if sql[i] == "'":
                        if i + 1 < n and sql[i + 1] == "'":
                            i += 2
                            continue
                        i += 1
                        break
                    i += 1
                out_nc.append(sql[start:i])
                out_nl.append("''")
                continue

        # String single-quoted '...' (com '' escapado)
        if ch == "'":
            start = i
            i += 1
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            out_nc.append(sql[start:i])
            out_nl.append("''")
            continue

        # Dollar-quoted string PostgreSQL: $$...$$ ou $tag$...$tag$
        if ch == "$":
            m = DOLLAR_TAG_RE.match(sql, i)
            if m:
                tag = m.group(0)
                end_idx = sql.find(tag, m.end())
                if end_idx != -1:
                    raw_end = end_idx + len(tag)
                    out_nc.append(sql[i:raw_end])
                    out_nl.append("''")
                    i = raw_end
                    continue
                # Tag não fechada: trata o resto como literal para impedir bypass
                out_nc.append(sql[i:])
                out_nl.append("''")
                break

        # Identificador entre aspas duplas "..." (preserva em ambos, com conteúdo intacto)
        if ch == '"':
            start = i
            i += 1
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            ident = sql[start:i]
            out_nc.append(ident)
            out_nl.append(ident)
            continue

        # Identificador entre crases `...`
        if ch == "`":
            start = i
            i += 1
            while i < n:
                if sql[i] == "`":
                    if i + 1 < n and sql[i + 1] == "`":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            ident = sql[start:i]
            out_nc.append(ident)
            out_nl.append(ident)
            continue

        out_nc.append(ch)
        out_nl.append(ch)
        i += 1

    return "".join(out_nc).strip(), "".join(out_nl).strip()


# Token: (kind, value)
# kind em {"WORD", "QUOTED", "STR", "PUNCT", "OP"}
def _tokenize(sql_no_literals: str) -> List[Tuple[str, str]]:
    tokens: List[Tuple[str, str]] = []
    n = len(sql_no_literals)
    i = 0
    while i < n:
        ch = sql_no_literals[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "'" and i + 1 < n and sql_no_literals[i + 1] == "'":
            tokens.append(("STR", "''"))
            i += 2
            continue
        if ch == '"':
            start = i
            i += 1
            while i < n:
                if sql_no_literals[i] == '"':
                    if i + 1 < n and sql_no_literals[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            tokens.append(("QUOTED", sql_no_literals[start:i]))
            continue
        if ch == "`":
            start = i
            i += 1
            while i < n:
                if sql_no_literals[i] == "`":
                    if i + 1 < n and sql_no_literals[i + 1] == "`":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            tokens.append(("QUOTED", sql_no_literals[start:i]))
            continue
        if ch.isalpha() or ch == "_":
            start = i
            i += 1
            while i < n and (sql_no_literals[i].isalnum() or sql_no_literals[i] == "_"):
                i += 1
            tokens.append(("WORD", sql_no_literals[start:i]))
            continue
        if ch in ("(", ")", ",", ";", "."):
            tokens.append(("PUNCT", ch))
            i += 1
            continue
        if ch == ":" and i + 1 < n and sql_no_literals[i + 1] == ":":
            tokens.append(("OP", "::"))
            i += 2
            continue
        tokens.append(("OP", ch))
        i += 1
    return tokens


def _unquote_ident(token_val: str) -> str:
    if len(token_val) >= 2 and token_val[0] == '"' and token_val[-1] == '"':
        return token_val[1:-1].replace('""', '"')
    if len(token_val) >= 2 and token_val[0] == "`" and token_val[-1] == "`":
        return token_val[1:-1].replace("``", "`")
    return token_val


def _read_qualified_name(tokens: List[Tuple[str, str]], idx: int) -> Tuple[Optional[str], int]:
    """Lê nome simples ou schema.tabela a partir de idx."""
    if idx >= len(tokens):
        return None, idx
    kind, val = tokens[idx]
    if kind not in ("WORD", "QUOTED"):
        return None, idx
    parts = [_unquote_ident(val)]
    pos = idx + 1
    while pos + 1 < len(tokens) and tokens[pos] == ("PUNCT", ".") and tokens[pos + 1][0] in ("WORD", "QUOTED"):
        parts.append(_unquote_ident(tokens[pos + 1][1]))
        pos += 2
    return ".".join(parts), pos


def _skip_parens(tokens: List[Tuple[str, str]], idx: int) -> int:
    """Assume tokens[idx] == ('PUNCT', '('); retorna índice após ')' correspondente."""
    depth = 0
    pos = idx
    while pos < len(tokens):
        if tokens[pos] == ("PUNCT", "("):
            depth += 1
        elif tokens[pos] == ("PUNCT", ")"):
            depth -= 1
            if depth == 0:
                return pos + 1
        pos += 1
    return len(tokens)


def extract_bind_params(sql_no_strings: str) -> List[str]:
    seen: Set[str] = set()
    ordered: List[str] = []
    # Remove casts PostgreSQL "::type" antes de buscar ":param"
    cleaned = re.sub(r"::[a-zA-Z_][a-zA-Z0-9_]*", " ", sql_no_strings)
    for match in PARAM_RE.finditer(cleaned):
        name = match.group(1)
        if name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered


def extract_cte_names(sql_no_strings: str) -> Set[str]:
    tokens = _tokenize(sql_no_strings)
    ctes: Set[str] = set()
    n = len(tokens)
    i = 0
    while i < n:
        if tokens[i][0] == "WORD" and tokens[i][1].upper() == "WITH":
            i += 1
            if i < n and tokens[i][0] == "WORD" and tokens[i][1].upper() == "RECURSIVE":
                i += 1
            while i < n:
                if tokens[i][0] not in ("WORD", "QUOTED"):
                    break
                cte_name = _unquote_ident(tokens[i][1]).lower()
                i += 1
                # Opcional lista de colunas: cte (a, b) AS (...)
                if i < n and tokens[i] == ("PUNCT", "("):
                    i = _skip_parens(tokens, i)
                # Opcional MATERIALIZED / NOT MATERIALIZED
                if i < n and tokens[i][0] == "WORD" and tokens[i][1].upper() == "AS":
                    i += 1
                else:
                    break
                if i < n and tokens[i][0] == "WORD" and tokens[i][1].upper() == "NOT":
                    i += 1
                if i < n and tokens[i][0] == "WORD" and tokens[i][1].upper() == "MATERIALIZED":
                    i += 1
                if i < n and tokens[i] == ("PUNCT", "("):
                    ctes.add(cte_name)
                    i = _skip_parens(tokens, i)
                else:
                    break
                if i < n and tokens[i] == ("PUNCT", ","):
                    i += 1
                    continue
                break
        else:
            i += 1
    return ctes


def _is_extract_from(tokens: List[Tuple[str, str]], from_idx: int) -> bool:
    """Ignora FROM dentro de EXTRACT(MONTH FROM data) e SUBSTRING(x FROM 1 FOR 3)."""
    depth = 0
    for j in range(from_idx - 1, -1, -1):
        if tokens[j] == ("PUNCT", ")"):
            depth += 1
        elif tokens[j] == ("PUNCT", "("):
            if depth == 0:
                if j > 0 and tokens[j - 1][0] == "WORD" and tokens[j - 1][1].upper() in (
                    "EXTRACT",
                    "SUBSTRING",
                    "TRIM",
                    "POSITION",
                    "OVERLAY",
                ):
                    return True
                return False
            depth -= 1
    return False


def _record_table(
    name: Optional[str],
    ctes: Set[str],
    seen: Set[str],
    ordered: List[str],
    is_func_call: bool = False,
) -> None:
    if not name:
        return
    low = name.lower()
    short = low.split(".")[-1]
    if short in ctes:
        return
    if is_func_call and short in SAFE_TABLE_FUNCTIONS:
        return
    if low in SAFE_TABLE_FUNCTIONS:
        return
    if low not in seen:
        seen.add(low)
        ordered.append(name)


def extract_referenced_tables(sql_no_strings: str) -> List[str]:
    """
    Extrai todas as tabelas referenciadas em FROM (incluindo vírgulas implícitas:
    FROM public.a, public.b), JOINs explícitos e ONLY table.
    """
    tokens = _tokenize(sql_no_strings)
    ctes = extract_cte_names(sql_no_strings)
    tables: List[str] = []
    seen: Set[str] = set()
    n = len(tokens)
    i = 0

    from_end_keywords = CLAUSE_STOP_KEYWORDS - {"ON", "USING"}
    from_depths: Set[int] = set()
    depth = 0

    def skip_alias_if_any(pos: int) -> int:
        if pos < n and tokens[pos][0] == "WORD" and tokens[pos][1].upper() == "AS":
            pos += 1
            if pos < n and tokens[pos][0] in ("WORD", "QUOTED"):
                pos += 1
        elif pos < n and tokens[pos][0] in ("WORD", "QUOTED"):
            tok_upper = tokens[pos][1].upper()
            if (
                tokens[pos][0] == "QUOTED"
                or (
                    tok_upper not in CLAUSE_STOP_KEYWORDS
                    and tok_upper != "JOIN"
                    and tok_upper not in JOIN_MODIFIERS
                )
            ):
                pos += 1
        if pos < n and tokens[pos] == ("PUNCT", "("):
            pos = _skip_parens(tokens, pos)
        return pos

    def consume_table_at(pos: int) -> int:
        while pos < n and tokens[pos][0] == "WORD" and tokens[pos][1].upper() in ("ONLY", "LATERAL"):
            pos += 1
        if pos >= n or tokens[pos] == ("PUNCT", "("):
            return pos
        name, next_pos = _read_qualified_name(tokens, pos)
        if name is None:
            return pos
        is_func = next_pos < n and tokens[next_pos] == ("PUNCT", "(")
        _record_table(name, ctes, seen, tables, is_func_call=is_func)
        pos = next_pos
        if is_func:
            pos = _skip_parens(tokens, pos)
        return skip_alias_if_any(pos)

    while i < n:
        kind, val = tokens[i]
        upper = val.upper() if kind == "WORD" else ""

        if tokens[i] == ("PUNCT", "("):
            depth += 1
            i += 1
            continue
        if tokens[i] == ("PUNCT", ")"):
            from_depths.discard(depth)
            depth = max(0, depth - 1)
            i += 1
            # Após fechar subquery em FROM (SELECT ...) alias, ainda pode haver ", outra_tabela"
            if depth in from_depths:
                i = skip_alias_if_any(i)
            continue

        if upper == "FROM" and not _is_extract_from(tokens, i):
            from_depths.add(depth)
            next_pos = consume_table_at(i + 1)
            i = next_pos if next_pos > i + 1 else i + 1
            continue

        if upper == "JOIN":
            from_depths.add(depth)
            next_pos = consume_table_at(i + 1)
            i = next_pos if next_pos > i + 1 else i + 1
            continue

        if tokens[i] == ("PUNCT", ",") and depth in from_depths:
            next_pos = consume_table_at(i + 1)
            i = next_pos if next_pos > i + 1 else i + 1
            continue

        if upper in from_end_keywords and depth in from_depths:
            from_depths.discard(depth)

        i += 1

    return tables


def _find_forbidden_keyword(
    tokens: List[Tuple[str, str]],
    allow_only_select: bool,
) -> Optional[str]:
    n = len(tokens)
    # 1. Frases sempre bloqueadas mesmo com allow_only_select=False
    for i in range(n - 1):
        if tokens[i][0] == "WORD" and tokens[i + 1][0] == "WORD":
            pair = (tokens[i][1].upper(), tokens[i + 1][1].upper())
            if pair in ALWAYS_BLOCKED_PHRASES:
                return f"{pair[0]} {pair[1]}"

    for i, (kind, val) in enumerate(tokens):
        if kind != "WORD":
            continue
        upper = val.upper()
        prev_is_dot = i > 0 and tokens[i - 1] == ("PUNCT", ".")
        prev_is_as = i > 0 and tokens[i - 1][0] == "WORD" and tokens[i - 1][1].upper() == "AS"
        next_is_paren = i + 1 < n and tokens[i + 1] == ("PUNCT", "(")

        # Funções perigosas sempre bloqueadas em leitura; subset crítico sempre bloqueado
        if upper in ALWAYS_BLOCKED_KEYWORDS and not prev_is_as:
            return upper
        if upper in DANGEROUS_FUNCTIONS and next_is_paren:
            return upper

        # COPY ... PROGRAM sempre bloqueado
        if upper == "COPY" and not prev_is_dot and not prev_is_as:
            if any(t[0] == "WORD" and t[1].upper() == "PROGRAM" for t in tokens[i + 1 :]):
                return "COPY PROGRAM"

        if allow_only_select:
            # Permite EXPLAIN ANALYZE SELECT ... mas bloqueia ANALYZE tabela
            if upper == "ANALYZE" and i > 0 and tokens[i - 1][0] == "WORD" and tokens[i - 1][1].upper() == "EXPLAIN":
                continue
            if upper in READONLY_FORBIDDEN_KEYWORDS and not prev_is_dot and not prev_is_as:
                return upper
            if upper in DANGEROUS_FUNCTIONS and not prev_is_dot and not prev_is_as:
                return upper
            # Bloqueia cláusulas de lock de linha (FOR SHARE / FOR NO KEY UPDATE / FOR KEY SHARE)
            if upper == "FOR" and i + 1 < n and tokens[i + 1][0] == "WORD":
                nxt = tokens[i + 1][1].upper()
                if nxt in ("SHARE", "KEY", "NO"):
                    return f"FOR {nxt}"
    return None


def validate_sql_query(
    raw_sql: str,
    allow_only_select: bool = True,
    allowed_tables: Optional[List[str]] = None,
) -> Dict[str, Any]:
    if not isinstance(raw_sql, str) or not raw_sql.strip():
        return {
            "valid": False,
            "errors": ["A consulta SQL está vazia."],
            "warnings": [],
            "params": [],
            "tables": [],
        }

    no_comments, no_literals = strip_sql_comments_and_literals(raw_sql)
    errors: List[str] = []
    warnings: List[str] = []

    if not no_comments:
        return {
            "valid": False,
            "errors": ["A consulta contém apenas comentários."],
            "warnings": [],
            "params": [],
            "tables": [],
        }

    without_trailing = no_comments.rstrip().rstrip(";").strip()
    no_literals_clean = no_literals.rstrip().rstrip(";").strip()
    tokens = _tokenize(no_literals_clean)

    # Múltiplos statements: qualquer ';' fora de literais e comentários
    if any(t == ("PUNCT", ";") for t in tokens):
        errors.append(
            "Apenas uma única instrução SQL por execução é permitida (múltiplos statements bloqueados)."
        )

    first_word = tokens[0][1].upper() if tokens and tokens[0][0] == "WORD" else ""
    if allow_only_select:
        if first_word not in ("SELECT", "WITH", "EXPLAIN"):
            errors.append("Somente consultas de leitura iniciadas por SELECT ou WITH são permitidas.")
    else:
        if first_word not in ("SELECT", "WITH", "EXPLAIN"):
            warnings.append("Instrução fora do padrão SELECT; verifique permissões de usuário.")

    forbidden = _find_forbidden_keyword(tokens, allow_only_select=allow_only_select)
    if forbidden:
        if allow_only_select:
            errors.append(
                f"Comando '{forbidden}' bloqueado: esta conexão permite apenas consultas SELECT de leitura."
            )
        else:
            errors.append(f"Operação de alto risco '{forbidden}' bloqueada pela política de segurança.")

    params = extract_bind_params(no_literals_clean)
    tables = extract_referenced_tables(no_literals_clean)

    # Checagem de tabelas autorizadas (allowlist)
    if allowed_tables is not None and len(allowed_tables) > 0:
        allowed_lower = {t.strip().lower() for t in allowed_tables if t and t.strip()}
        allowed_short = {t.split(".")[-1] for t in allowed_lower}
        unauthorized = []
        for tbl in tables:
            t_low = tbl.lower()
            t_short = t_low.split(".")[-1]
            if t_low not in allowed_lower and t_short not in allowed_short:
                unauthorized.append(tbl)
        if unauthorized:
            errors.append(
                f"Acesso negado à(s) tabela(s) não autorizada(s): {', '.join(unauthorized)}. "
                "Solicite autorização na página Banco de dados."
            )

    has_select_star = any(
        tokens[i][0] == "WORD"
        and tokens[i][1].upper() == "SELECT"
        and i + 1 < len(tokens)
        and tokens[i + 1] == ("OP", "*")
        for i in range(len(tokens))
    )
    has_limit = any(t[0] == "WORD" and t[1].upper() in ("LIMIT", "FETCH") for t in tokens)
    if has_select_star and not has_limit:
        warnings.append(
            "Consulta usa SELECT * sem LIMIT; o servidor aplicará o limite máximo de linhas automaticamente."
        )

    if re.search(r"\bOR\s+1\s*=\s*1\b", no_literals_clean, re.IGNORECASE):
        warnings.append("Padrão suspeito 'OR 1=1' detectado. Prefira filtros com parâmetros (:param).")

    return {
        "valid": len(errors) == 0,
        "sql": without_trailing,
        "errors": errors,
        "warnings": warnings,
        "params": params,
        "tables": tables,
    }


def validate_readonly_sql(raw_sql: str) -> str:
    """Atalho compatível com sql_engine.py."""
    res = validate_sql_query(raw_sql, allow_only_select=True)
    if not res["valid"]:
        raise ValueError(" ".join(res["errors"]))
    return str(res["sql"])
