#!/usr/bin/env python3
"""
DATA AI AGENT — Motor SQL real (SQLite em memória) para o Agente SQL.
Carrega current.csv como tabela 'dados', valida rigorosamente somente leitura (SELECT/WITH)
e retorna schema, colunas, linhas e tempo de execução em JSON.
"""

import json
import re
import sqlite3
import sys
import time
import warnings
from typing import Any, Dict, List

import pandas as pd

from data_processor import clean_json_value, read_current_csv
from sql_guard import validate_readonly_sql

warnings.filterwarnings("ignore")

MAX_ROWS = 200
MAX_QUERY_SEC = 10.0


def load_df_into_sqlite(df: pd.DataFrame) -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    # Preserva tipos adequados no SQLite
    df.to_sql("dados", conn, index=False, if_exists="replace")
    return conn


def get_schema_info(conn: sqlite3.Connection, df: pd.DataFrame) -> Dict[str, Any]:
    cur = conn.execute("PRAGMA table_info(dados)")
    cols = []
    for row in cur.fetchall():
        name = str(row[1])
        dtype = str(row[2] or "TEXT")
        samples = [str(clean_json_value(v)) for v in df[name].dropna().unique()[:3]] if name in df.columns else []
        cols.append({"name": name, "sqliteType": dtype, "sampleValues": samples})
    return {"tableName": "dados", "rowCount": int(len(df)), "columns": cols}


def _readonly_authorizer(action_code: int, _arg1: Any, _arg2: Any, _db: Any, _trigger: Any) -> int:
    allowed = {
        sqlite3.SQLITE_SELECT,
        sqlite3.SQLITE_READ,
        sqlite3.SQLITE_FUNCTION,
    }
    if hasattr(sqlite3, "SQLITE_RECURSIVE"):
        allowed.add(sqlite3.SQLITE_RECURSIVE)
    return sqlite3.SQLITE_OK if action_code in allowed else sqlite3.SQLITE_DENY


def main() -> None:
    t0 = time.perf_counter()
    payload = json.loads(sys.stdin.read() or "{}")
    action = payload.get("action", "query")
    current_csv = payload["currentCsv"]

    df = read_current_csv(current_csv)
    conn = load_df_into_sqlite(df)
    try:
        schema = get_schema_info(conn, df)
        if action == "schema":
            print(json.dumps({"ok": True, "schema": schema}, ensure_ascii=False))
            return

        raw_sql = str(payload.get("sql") or "")
        safe_sql = validate_readonly_sql(raw_sql)

        deadline = time.monotonic() + MAX_QUERY_SEC
        conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10_000)
        conn.set_authorizer(_readonly_authorizer)
        try:
            cur = conn.execute(safe_sql)
        finally:
            conn.set_authorizer(None)
            conn.set_progress_handler(None, 0)
        col_names = [desc[0] for desc in cur.description] if cur.description else []
        fetched = cur.fetchmany(MAX_ROWS + 1)
        truncated = len(fetched) > MAX_ROWS
        rows_raw = fetched[:MAX_ROWS]
        rows: List[List[Any]] = [[clean_json_value(v) for v in row] for row in rows_raw]
        elapsed_ms = int((time.perf_counter() - t0) * 1000)

        print(
            json.dumps(
                {
                    "ok": True,
                    "sql": safe_sql,
                    "columns": col_names,
                    "rows": rows,
                    "rowCount": len(rows),
                    "truncated": truncated,
                    "executionMs": elapsed_ms,
                    "schema": schema,
                },
                ensure_ascii=False,
            )
        )
    finally:
        conn.close()


def format_sqlite_error(exc: Exception) -> str:
    raw = str(exc or "").strip()
    m_table = re.search(r"no such table:\s*([a-zA-Z0-9_.\"'\-]+)", raw, flags=re.IGNORECASE)
    if m_table:
        name = m_table.group(1).strip('"\'')
        return (
            f'A tabela "{name}" não foi encontrada na base carregada. '
            'Neste ambiente de arquivo local, utilize a tabela "dados".'
        )
    m_col = re.search(r"no such column:\s*([a-zA-Z0-9_.\"'\-]+)", raw, flags=re.IGNORECASE)
    if m_col:
        col = m_col.group(1).strip('"\'')
        return f'A coluna "{col}" não existe na tabela "dados". Confira os nomes das colunas disponíveis.'
    m_amb = re.search(r"ambiguous column name:\s*([a-zA-Z0-9_.\"]+)", raw, flags=re.IGNORECASE)
    if m_amb:
        col = m_amb.group(1).strip('"\'')
        return f'A coluna "{col}" é ambígua. Informe o nome ou alias da tabela (ex.: dados.{col}).'
    if re.search(r"\bsyntax error\b", raw, flags=re.IGNORECASE):
        return "Há um erro de sintaxe na consulta SQL. Revise vírgulas, aspas, parênteses e palavras-chave."
    return raw or "Não foi possível executar a consulta SQL."


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": format_sqlite_error(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
