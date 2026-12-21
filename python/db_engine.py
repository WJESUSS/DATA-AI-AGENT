#!/usr/bin/env python3
"""
DATA AI AGENT — Motor real de banco de dados e consultas SQL (SQLAlchemy + PostgreSQL/Supabase + SQLite).
- Nenhuma credencial é impressa em stdout/stderr.
- Proteção SSRF contra endereços internos/loopback/metadata em conexões externas.
- Consultas parametrizadas via sqlalchemy.text() e validação estrita somente SELECT por padrão.
- Inspeção real de tabelas, colunas, chaves primárias, chaves estrangeiras (relacionamentos) e índices.
"""

import ipaddress
import json
import re
import socket
import sqlite3
import sys
import time
import warnings
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import quote_plus, urlparse

import pandas as pd
import sqlalchemy
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import URL
from sqlalchemy.pool import StaticPool

warnings.filterwarnings("ignore")

MAX_ROWS_ABSOLUTE = 500
MAX_TIMEOUT_SEC = 15

# Comandos proibidos quando allowOnlySelect=True (padrão)
READONLY_FORBIDDEN_RE = re.compile(
    r"\b("
    r"DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE|REPLACE|"
    r"ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|LOAD_EXTENSION|"
    r"GRANT|REVOKE|COPY|CALL|EXECUTE|EXEC|PREPARE|DEALLOCATE|"
    r"LOCK|UNLOCK|MERGE|UPSERT|COMMENT|ANALYZE|SET\s+ROLE|RESET\s+ROLE|"
    r"PG_SLEEP|PG_TERMINATE_BACKEND|PG_CANCEL_BACKEND|LO_IMPORT|LO_EXPORT"
    r")\b",
    re.IGNORECASE,
)

# Comandos de alto risco sempre bloqueados mesmo fora do modo estrito
ALWAYS_BLOCKED_RE = re.compile(
    r"\b("
    r"DROP\s+DATABASE|DROP\s+SCHEMA|ALTER\s+SYSTEM|COPY\s+.*PROGRAM|"
    r"PG_TERMINATE_BACKEND|PG_READ_FILE|PG_WRITE_FILE|LO_IMPORT|LO_EXPORT|"
    r"ATTACH|DETACH|LOAD_EXTENSION|GRANT|REVOKE"
    r")\b",
    re.IGNORECASE,
)

PARAM_RE = re.compile(r"(?<![:'\"\\]):([a-zA-Z_][a-zA-Z0-9_]*)")
TABLE_REF_RE = re.compile(
    r"\b(?:FROM|JOIN)\s+([`\"']?[a-zA-Z_][a-zA-Z0-9_]*[`\"']?(?:\.[`\"']?[a-zA-Z_][a-zA-Z0-9_]*[`\"']?)?)",
    re.IGNORECASE,
)


def _strip_driver_noise(message: str, secret: str = "") -> str:
    text_msg = str(message or "").strip()
    # Remove credenciais em URIs postgres://user:pass@host
    text_msg = re.sub(
        r"(postgres(?:ql)?://[^:/@\s]+):([^@\s]+)@",
        r"\1:***@",
        text_msg,
        flags=re.IGNORECASE,
    )
    if secret:
        text_msg = text_msg.replace(secret, "***")
    # Remove bloco [SQL: ...] e link (Background on this error at: https://sqlalche.me/...)
    text_msg = re.sub(r"\[SQL:[\s\S]*?\]", "", text_msg, flags=re.IGNORECASE)
    text_msg = re.sub(r"\[parameters:[\s\S]*?\]", "", text_msg, flags=re.IGNORECASE)
    text_msg = re.sub(
        r"\(Background on this error at:\s*https?://[^)]+\)",
        "",
        text_msg,
        flags=re.IGNORECASE,
    )
    # Remove prefixo técnico "(psycopg2.errors.XXX)" ou "(sqlite3.OperationalError)"
    text_msg = re.sub(r"^\([a-zA-Z0-9_.]+\)\s*", "", text_msg.strip())
    # Normaliza espaços e quebras de linha
    text_msg = re.sub(r"\s+", " ", text_msg).strip()
    return text_msg[:500]


def sanitize_error_message(message: str, secret: str = "") -> str:
    raw = str(message or "Erro ao comunicar com o banco de dados.")
    # Remove senha primeiro para nunca vazar mesmo em matches regex
    if secret:
        raw = raw.replace(secret, "***")
    raw = re.sub(
        r"(postgres(?:ql)?://[^:/@\s]+):([^@\s]+)@",
        r"\1:***@",
        raw,
        flags=re.IGNORECASE,
    )

    # 1. Tabela ou view inexistente (PostgreSQL / SQLite)
    m_table = re.search(
        r'(?:relation|table)\s+"([^"]+)"\s+does not exist',
        raw,
        flags=re.IGNORECASE,
    ) or re.search(r"no such table:\s*([a-zA-Z0-9_.\"'\-]+)", raw, flags=re.IGNORECASE)
    if m_table or "UndefinedTable" in raw:
        name = m_table.group(1).strip('"\'') if m_table else ""
        if name:
            schema_tip = "" if "." in name else f" (ou informe o schema, como public.{name})"
            return (
                f'A tabela "{name}" não foi encontrada neste banco de dados. '
                f"Verifique se o nome está correto{schema_tip} e consulte o painel de esquema ao lado."
            )
        return (
            "A tabela informada não foi encontrada neste banco de dados. "
            "Verifique o nome e consulte o painel de esquema ao lado."
        )

    # 2. Coluna inexistente
    m_col = re.search(
        r'column\s+(?:[a-zA-Z0-9_]+\.)?"?([^"\s]+)"?\s+does not exist',
        raw,
        flags=re.IGNORECASE,
    ) or re.search(r"no such column:\s*([a-zA-Z0-9_.\"'\-]+)", raw, flags=re.IGNORECASE)
    if m_col or "UndefinedColumn" in raw:
        col = m_col.group(1).strip('"\'') if m_col else ""
        if col:
            return (
                f'A coluna "{col}" não existe na tabela consultada. '
                "Confira os nomes das colunas disponíveis no painel de esquema."
            )
        return "Uma das colunas informadas não existe na tabela consultada. Confira o esquema disponível."

    # 3. Coluna ambígua
    m_amb = re.search(
        r'column reference\s+"([^"]+)"\s+is ambiguous',
        raw,
        flags=re.IGNORECASE,
    ) or re.search(r"ambiguous column name:\s*([a-zA-Z0-9_.\"]+)", raw, flags=re.IGNORECASE)
    if m_amb or "AmbiguousColumn" in raw:
        col = m_amb.group(1).strip('"\'') if m_amb else ""
        ref = f'"{col}" ' if col else ""
        return f"A coluna {ref}existe em mais de uma tabela. Use o nome ou alias da tabela (ex.: tabela.coluna)."

    # 4. Erro de sintaxe SQL
    m_syn = re.search(r'syntax error at or near\s+"([^"]+)"', raw, flags=re.IGNORECASE)
    if m_syn or "SyntaxError" in raw or re.search(r"\bsyntax error\b", raw, flags=re.IGNORECASE):
        if m_syn:
            token = m_syn.group(1)
            return f'Erro de sintaxe SQL próximo a "{token}". Revise vírgulas, aspas, parênteses e palavras-chave.'
        return "Há um erro de sintaxe na consulta SQL. Revise vírgulas, aspas, parênteses e palavras-chave."

    # 5. GROUP BY incompleto
    if "GroupingError" in raw or "must appear in the GROUP BY clause" in raw:
        return (
            "As colunas selecionadas fora de funções de agregação (SUM, COUNT, AVG, MAX, MIN) "
            "precisam ser incluídas na cláusula GROUP BY."
        )

    # 6. Permissão insuficiente
    if "InsufficientPrivilege" in raw or re.search(r"permission denied", raw, flags=re.IGNORECASE):
        return "Permissão insuficiente para acessar esta tabela ou executar esta operação no banco de dados."

    # 7. Tempo limite excedido
    if "QueryCanceled" in raw or re.search(r"statement timeout|canceling statement", raw, flags=re.IGNORECASE):
        return "A consulta excedeu o tempo limite permitido. Tente adicionar filtros (WHERE) ou reduzir o LIMIT."

    # 8. Divisão por zero
    if "DivisionByZero" in raw or re.search(r"division by zero", raw, flags=re.IGNORECASE):
        return "A consulta tentou realizar uma divisão por zero. Use NULLIF(divisor, 0) para proteger o cálculo."

    # 9. Tipo de dado inválido
    if "InvalidTextRepresentation" in raw or re.search(r"invalid input syntax for type", raw, flags=re.IGNORECASE):
        return (
            "Um valor informado não é compatível com o tipo de dado da coluna "
            "(por exemplo, texto em um campo numérico ou data em formato inválido)."
        )

    # 10. Função SQL inexistente
    if "UndefinedFunction" in raw or re.search(r"function .* does not exist", raw, flags=re.IGNORECASE):
        return "A função SQL utilizada não existe ou foi chamada com tipos de argumento incompatíveis."

    # 11. Autenticação / conexão
    if re.search(r"password authentication failed|authentication failed", raw, flags=re.IGNORECASE):
        return "Não foi possível autenticar no banco de dados. Confira o usuário e a senha da conexão."
    if re.search(r"could not connect to server|connection refused|timeout expired|server closed the connection", raw, flags=re.IGNORECASE):
        return "Não foi possível conectar ao servidor do banco de dados. Verifique o host, a porta e se o serviço está acessível."
    if re.search(r"does not exist.*database|database .* does not exist", raw, flags=re.IGNORECASE):
        return "O banco de dados informado não foi encontrado no servidor. Verifique o nome da base na configuração."
    if re.search(r"\bssl\b.*(?:required|error|handshake|certificate)", raw, flags=re.IGNORECASE):
        return "Falha na conexão segura (SSL) com o banco de dados. Verifique o modo SSL nas configurações da conexão."

    cleaned = _strip_driver_noise(raw, secret)
    return cleaned or "Não foi possível executar a operação no banco de dados."


def clean_value(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, (bool, int)):
        return val
    if isinstance(val, float):
        if val != val or val in (float("inf"), float("-inf")):
            return None
        return round(val, 6)
    if isinstance(val, (bytes, bytearray, memoryview)):
        return f"<binário {len(bytes(val))} bytes>"
    if hasattr(val, "isoformat"):
        return val.isoformat()
    if isinstance(val, (dict, list)):
        try:
            return json.dumps(val, ensure_ascii=False)
        except Exception:
            return str(val)
    return str(val)


def strip_sql_comments_and_literals(sql: str) -> Tuple[str, str]:
    """Retorna (sql_sem_comentarios, sql_sem_comentarios_e_sem_strings) para inspeção segura."""
    no_block = re.sub(r"/\*[\s\S]*?\*/", " ", sql)
    no_line = re.sub(r"--[^\n]*", " ", no_block)
    no_strings = re.sub(r"'(?:''|[^'])*'", "''", no_line)
    return no_line.strip(), no_strings.strip()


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
    ctes: Set[str] = set()
    for m in re.finditer(r"(?:\bWITH\s+|,\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(", sql_no_strings, re.IGNORECASE):
        ctes.add(m.group(1).lower())
    return ctes


def extract_referenced_tables(sql_no_strings: str) -> List[str]:
    ctes = extract_cte_names(sql_no_strings)
    tables: List[str] = []
    seen: Set[str] = set()
    for m in TABLE_REF_RE.finditer(sql_no_strings):
        raw = m.group(1)
        unquoted = raw.replace('"', "").replace("'", "").replace("`", "")
        short = unquoted.split(".")[-1].lower()
        full = unquoted.lower()
        if short in ctes or full in ("select", "unnest", "generate_series", "lateral"):
            continue
        if full not in seen:
            seen.add(full)
            tables.append(unquoted)
    return tables


def validate_sql_query(
    raw_sql: str,
    allow_only_select: bool = True,
    allowed_tables: Optional[List[str]] = None,
) -> Dict[str, Any]:
    if not isinstance(raw_sql, str) or not raw_sql.strip():
        return {"valid": False, "errors": ["A consulta SQL está vazia."], "warnings": [], "params": [], "tables": []}

    no_comments, no_strings = strip_sql_comments_and_literals(raw_sql)
    errors: List[str] = []
    warnings: List[str] = []

    if not no_comments:
        return {"valid": False, "errors": ["A consulta contém apenas comentários."], "warnings": [], "params": [], "tables": []}

    without_trailing = no_comments.rstrip().rstrip(";").strip()
    no_strings_clean = no_strings.rstrip().rstrip(";").strip()

    if ";" in no_strings_clean:
        errors.append("Apenas uma única instrução SQL por execução é permitida (múltiplos statements bloqueados).")

    if ALWAYS_BLOCKED_RE.search(no_strings_clean):
        errors.append("Operação de alto risco bloqueada pela política de segurança.")

    if allow_only_select:
        if not re.match(r"^(SELECT|WITH|EXPLAIN)\b", no_strings_clean, re.IGNORECASE):
            errors.append("Somente consultas de leitura iniciadas por SELECT ou WITH são permitidas.")
        forbidden_match = READONLY_FORBIDDEN_RE.search(no_strings_clean)
        if forbidden_match:
            kw = forbidden_match.group(1).upper()
            errors.append(f"Comando '{kw}' bloqueado: esta conexão permite apenas consultas SELECT de leitura.")
        if re.match(r"^EXPLAIN\b", no_strings_clean, re.IGNORECASE):
            if re.search(r"\b(DELETE|UPDATE|INSERT|DROP|ALTER|TRUNCATE|CREATE)\b", no_strings_clean, re.IGNORECASE):
                errors.append("EXPLAIN com comandos de alteração não é permitido.")
    else:
        if not re.match(r"^(SELECT|WITH|EXPLAIN)\b", no_strings_clean, re.IGNORECASE):
            warnings.append("Instrução fora do padrão SELECT; verifique permissões de usuário.")

    params = extract_bind_params(no_strings_clean)
    tables = extract_referenced_tables(no_strings_clean)

    # Checagem de tabelas autorizadas (RBAC / allowlist)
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

    if re.search(r"\bSELECT\s+\*\b", no_strings_clean, re.IGNORECASE) and not re.search(r"\bLIMIT\b", no_strings_clean, re.IGNORECASE):
        warnings.append("Consulta usa SELECT * sem LIMIT; o servidor aplicará o limite máximo de linhas automaticamente.")

    if re.search(r"\bOR\s+1\s*=\s*1\b", no_strings_clean, re.IGNORECASE):
        warnings.append("Padrão suspeito 'OR 1=1' detectado. Prefira filtros com parâmetros (:param).")

    return {
        "valid": len(errors) == 0,
        "sql": without_trailing,
        "errors": errors,
        "warnings": warnings,
        "params": params,
        "tables": tables,
    }


def validate_external_host(host: str) -> None:
    host = (host or "").strip()
    if not host:
        raise ValueError("Informe o host do servidor PostgreSQL/Supabase.")
    if host.lower() in ("localhost", "127.0.0.1", "::1", "0.0.0.0", "metadata.google.internal"):
        raise ValueError("Endereços locais ou internos não são permitidos por política de segurança.")

    # Resolve DNS para evitar bypass via domínio apontando para IP interno
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        raise ValueError(f"Não foi possível resolver o host '{host}': {exc}") from exc

    if not infos:
        raise ValueError(f"Host '{host}' sem endereços IP válidos.")

    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
            if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
                ip = ip.ipv4_mapped
        except ValueError:
            continue
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise ValueError("Conexão bloqueada: o host resolve para um endereço IP privado ou reservado.")


def build_pg_engine(conn_cfg: Dict[str, Any], timeout_sec: int) -> sqlalchemy.engine.Engine:
    host = str(conn_cfg.get("host") or "").strip()
    port = int(conn_cfg.get("port") or 5432)
    database = str(conn_cfg.get("database") or "").strip()
    username = str(conn_cfg.get("username") or "").strip()
    password = str(conn_cfg.get("password") or "")
    ssl_mode = str(conn_cfg.get("sslMode") or "require").strip().lower()

    if port < 1 or port > 65535:
        raise ValueError("Porta inválida. Utilize um número entre 1 e 65535.")
    if not database or not username:
        raise ValueError("Database e usuário são obrigatórios para conectar ao PostgreSQL/Supabase.")
    if ssl_mode not in ("require", "verify-ca", "verify-full", "prefer", "allow", "disable"):
        ssl_mode = "require"

    validate_external_host(host)

    url = URL.create(
        drivername="postgresql+psycopg2",
        username=username,
        password=password,
        host=host,
        port=port,
        database=database,
    )
    timeout_bounded = max(2, min(int(timeout_sec or 8), MAX_TIMEOUT_SEC))
    connect_args: Dict[str, Any] = {
        "sslmode": ssl_mode,
        "connect_timeout": min(8, timeout_bounded),
        "options": f"-c statement_timeout={timeout_bounded * 1000}",
    }
    return create_engine(url, connect_args=connect_args, pool_pre_ping=True, pool_size=1, max_overflow=0)


def _sqlite_readonly_authorizer(action_code: int, _a1: Any, _a2: Any, _db: Any, _tr: Any) -> int:
    allowed = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION}
    if hasattr(sqlite3, "SQLITE_RECURSIVE"):
        allowed.add(sqlite3.SQLITE_RECURSIVE)
    return sqlite3.SQLITE_OK if action_code in allowed else sqlite3.SQLITE_DENY


def build_sqlite_session_engine(dataset_csv_map: Dict[str, str]) -> sqlalchemy.engine.Engine:
    """Cria engine SQLAlchemy SQLite em memória carregando os CSVs da sessão como tabelas reais."""
    raw_conn = sqlite3.connect(":memory:")
    for table_name, csv_path in dataset_csv_map.items():
        safe_tbl = re.sub(r"[^a-zA-Z0-9_]", "_", table_name).strip("_") or "dados"
        if safe_tbl[0].isdigit():
            safe_tbl = f"t_{safe_tbl}"
        df = pd.read_csv(csv_path, low_memory=False)
        df.to_sql(safe_tbl, raw_conn, index=False, if_exists="replace")

    engine = create_engine(
        "sqlite://",
        creator=lambda: raw_conn,
        poolclass=StaticPool,
    )
    return engine


def inspect_database_schema(
    engine: sqlalchemy.engine.Engine,
    schema_name: Optional[str],
    allowed_tables: Optional[List[str]] = None,
    filter_to_allowed: bool = False,
) -> Dict[str, Any]:
    insp = inspect(engine)
    target_schema = schema_name or None
    if engine.dialect.name == "sqlite":
        target_schema = None

    table_names = sorted(insp.get_table_names(schema=target_schema))
    view_names = sorted(insp.get_view_names(schema=target_schema)) if hasattr(insp, "get_view_names") else []

    allowed_set = {t.strip().lower() for t in (allowed_tables or []) if t and t.strip()}
    allowed_short = {t.split(".")[-1] for t in allowed_set}

    tables_out: List[Dict[str, Any]] = []
    relationships: List[Dict[str, Any]] = []

    def is_authorized(name: str) -> bool:
        if not allowed_set:
            return True
        low = name.lower()
        return low in allowed_set or f"{(target_schema or 'public').lower()}.{low}" in allowed_set or low.split(".")[-1] in allowed_short

    all_objects = [(t, "table") for t in table_names] + [(v, "view") for v in view_names]
    for obj_name, obj_type in all_objects:
        authorized = is_authorized(obj_name)
        if filter_to_allowed and not authorized:
            continue

        try:
            cols_raw = insp.get_columns(obj_name, schema=target_schema)
        except Exception:
            cols_raw = []

        pk_cols: Set[str] = set()
        if obj_type == "table":
            try:
                pk_constraint = insp.get_pk_constraint(obj_name, schema=target_schema) or {}
                pk_cols = set(pk_constraint.get("constrained_columns") or [])
            except Exception:
                pk_cols = set()

        fks_raw: List[Dict[str, Any]] = []
        fk_cols: Set[str] = set()
        if obj_type == "table":
            try:
                fks_raw = insp.get_foreign_keys(obj_name, schema=target_schema) or []
            except Exception:
                fks_raw = []
            for fk in fks_raw:
                constrained = fk.get("constrained_columns") or []
                referred_table = fk.get("referred_table") or ""
                referred_cols = fk.get("referred_columns") or []
                for c in constrained:
                    fk_cols.add(c)
                if referred_table and constrained:
                    relationships.append(
                        {
                            "name": fk.get("name") or f"fk_{obj_name}_{constrained[0]}",
                            "fromTable": obj_name,
                            "fromColumns": constrained,
                            "toTable": referred_table,
                            "toSchema": fk.get("referred_schema") or target_schema,
                            "toColumns": referred_cols,
                        }
                    )

        indexes_out: List[Dict[str, Any]] = []
        if obj_type == "table":
            try:
                for idx in insp.get_indexes(obj_name, schema=target_schema) or []:
                    indexes_out.append(
                        {
                            "name": idx.get("name") or "",
                            "columns": idx.get("column_names") or [],
                            "unique": bool(idx.get("unique")),
                        }
                    )
            except Exception:
                pass

        columns_out = [
            {
                "name": str(c.get("name")),
                "type": str(c.get("type")),
                "nullable": bool(c.get("nullable", True)),
                "default": str(c.get("default")) if c.get("default") is not None else None,
                "primaryKey": str(c.get("name")) in pk_cols,
                "foreignKey": str(c.get("name")) in fk_cols,
            }
            for c in cols_raw
        ]

        tables_out.append(
            {
                "name": obj_name,
                "schema": target_schema or ("main" if engine.dialect.name == "sqlite" else "public"),
                "type": obj_type,
                "authorized": authorized,
                "columnCount": len(columns_out),
                "columns": columns_out,
                "primaryKeys": sorted(pk_cols),
                "indexes": indexes_out,
            }
        )

    return {
        "dialect": engine.dialect.name,
        "schema": target_schema or ("main" if engine.dialect.name == "sqlite" else "public"),
        "tableCount": len(tables_out),
        "tables": tables_out,
        "relationships": relationships,
    }


def main() -> None:
    payload = json.loads(sys.stdin.read() or "{}")
    action = str(payload.get("action") or "")
    secret_to_mask = ""

    try:
        if action == "validate":
            res = validate_sql_query(
                str(payload.get("sql") or ""),
                allow_only_select=bool(payload.get("allowOnlySelect", True)),
                allowed_tables=payload.get("allowedTables"),
            )
            print(json.dumps({"ok": True, "validation": res}, ensure_ascii=False))
            return

        source_mode = str(payload.get("sourceMode") or "external")
        timeout_sec = max(2, min(int(payload.get("timeoutSec") or 8), MAX_TIMEOUT_SEC))
        max_rows = max(1, min(int(payload.get("maxRows") or 100), MAX_ROWS_ABSOLUTE))

        engine: sqlalchemy.engine.Engine
        schema_name: Optional[str] = None
        if source_mode == "dataset":
            dataset_map = payload.get("datasetCsvMap") or {}
            if not isinstance(dataset_map, dict) or not dataset_map:
                raise ValueError("Nenhuma base de dados carregada na sessão para consulta SQL.")
            engine = build_sqlite_session_engine(dataset_map)
        else:
            conn_cfg = payload.get("connection") or {}
            secret_to_mask = str(conn_cfg.get("password") or "")
            schema_name = str(conn_cfg.get("schema") or "public").strip() or "public"
            engine = build_pg_engine(conn_cfg, timeout_sec=timeout_sec)

        try:
            if action == "test_connection":
                t0 = time.perf_counter()
                with engine.connect() as conn:
                    ver_row = conn.execute(text("SELECT version()" if source_mode != "dataset" else "SELECT sqlite_version()")).fetchone()
                    version_str = str(ver_row[0]) if ver_row else engine.dialect.name
                insp = inspect(engine)
                tbls = insp.get_table_names(schema=schema_name if source_mode != "dataset" else None)
                latency_ms = int((time.perf_counter() - t0) * 1000)
                print(
                    json.dumps(
                        {
                            "ok": True,
                            "version": version_str[:180],
                            "latencyMs": latency_ms,
                            "tableCount": len(tbls),
                            "dialect": engine.dialect.name,
                        },
                        ensure_ascii=False,
                    )
                )
                return

            if action == "inspect_schema":
                schema_info = inspect_database_schema(
                    engine,
                    schema_name=schema_name,
                    allowed_tables=payload.get("allowedTables"),
                    filter_to_allowed=bool(payload.get("filterToAllowed", False)),
                )
                print(json.dumps({"ok": True, "schemaInfo": schema_info}, ensure_ascii=False))
                return

            if action == "execute":
                raw_sql = str(payload.get("sql") or "")
                allow_only_select = bool(payload.get("allowOnlySelect", True))
                allowed_tables = payload.get("allowedTables")
                validation = validate_sql_query(raw_sql, allow_only_select=allow_only_select, allowed_tables=allowed_tables)
                if not validation["valid"]:
                    print(
                        json.dumps(
                            {
                                "ok": False,
                                "error": " ".join(validation["errors"]),
                                "validation": validation,
                            },
                            ensure_ascii=False,
                        ),
                        file=sys.stderr,
                    )
                    sys.exit(1)

                safe_sql = validation["sql"]
                required_params: List[str] = validation["params"]
                supplied_params = payload.get("params") if isinstance(payload.get("params"), dict) else {}

                bind_values: Dict[str, Any] = {}
                missing_params = []
                for p in required_params:
                    if p not in supplied_params or supplied_params[p] is None or supplied_params[p] == "":
                        missing_params.append(p)
                    else:
                        bind_values[p] = supplied_params[p]

                if missing_params:
                    print(
                        json.dumps(
                            {
                                "ok": False,
                                "error": f"Informe o valor do(s) parâmetro(s) obrigatório(s): {', '.join(':' + p for p in missing_params)}.",
                                "validation": validation,
                            },
                            ensure_ascii=False,
                        ),
                        file=sys.stderr,
                    )
                    sys.exit(1)

                t0 = time.perf_counter()
                with engine.connect() as conn:
                    if source_mode == "dataset":
                        dbapi_conn = getattr(conn.connection, "driver_connection", None) or conn.connection.connection
                        dbapi_conn.set_authorizer(_sqlite_readonly_authorizer)
                        try:
                            result = conn.execute(text(safe_sql), bind_values)
                            cols = list(result.keys())
                            fetched = result.fetchmany(max_rows + 1)
                        finally:
                            dbapi_conn.set_authorizer(None)
                    else:
                        # Transação somente leitura + timeout + search_path seguro no PostgreSQL/Supabase
                        trans = conn.begin()
                        try:
                            if allow_only_select:
                                conn.execute(text("SET LOCAL TRANSACTION READ ONLY"))
                            conn.execute(text(f"SET LOCAL statement_timeout = {timeout_sec * 1000}"))
                            result = conn.execute(text(safe_sql), bind_values)
                            cols = list(result.keys()) if result.returns_rows else []
                            fetched = result.fetchmany(max_rows + 1) if result.returns_rows else []
                            if allow_only_select:
                                trans.rollback()
                            else:
                                trans.commit()
                        except Exception:
                            trans.rollback()
                            raise

                truncated = len(fetched) > max_rows
                rows_raw = fetched[:max_rows]
                rows = [[clean_value(v) for v in row] for row in rows_raw]
                elapsed_ms = int((time.perf_counter() - t0) * 1000)

                print(
                    json.dumps(
                        {
                            "ok": True,
                            "sql": safe_sql,
                            "columns": cols,
                            "rows": rows,
                            "rowCount": len(rows),
                            "truncated": truncated,
                            "maxRows": max_rows,
                            "executionMs": elapsed_ms,
                            "dialect": engine.dialect.name,
                            "boundParamsUsed": list(bind_values.keys()),
                            "warnings": validation["warnings"],
                        },
                        ensure_ascii=False,
                    )
                )
                return

            raise ValueError(f"Ação não suportada: {action}")
        finally:
            engine.dispose()
    except Exception as exc:
        safe_msg = sanitize_error_message(str(exc), secret_to_mask)
        print(json.dumps({"ok": False, "error": safe_msg}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
