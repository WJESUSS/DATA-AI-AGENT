#!/usr/bin/env python3
"""
DATA AI AGENT — Testes de segurança da validação SQL.

Valida bloqueios de escrita, funções perigosas, múltiplos statements,
bloqueios de linha e allowlist de tabelas, além de garantir que consultas
legítimas continuam permitidas.

Uso: python scripts/sql_security_tests.py
"""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "python"))

from db_engine import validate_sql_query  # noqa: E402


def is_valid(sql: str, allowed_tables=None) -> bool:
    return bool(validate_sql_query(sql, allow_only_select=True, allowed_tables=allowed_tables)["valid"])


CASES = [
    ("SELECT simples permitido", "SELECT * FROM dados LIMIT 10", True),
    ("WITH permitido", "WITH x AS (SELECT 1 AS n) SELECT n FROM x", True),
    ("EXPLAIN permitido", "EXPLAIN SELECT 1", True),
    ("comentário malicioso não executa", "SELECT 1 -- DROP TABLE dados", True),
    ("string literal com DROP é inofensiva", "SELECT 'DROP TABLE dados' AS texto", True),
    ("múltiplos statements", "SELECT 1; DROP TABLE dados", False),
    ("DELETE", "DELETE FROM dados", False),
    ("UPDATE", "UPDATE dados SET valor = 0", False),
    ("CTE com DELETE", "WITH x AS (DELETE FROM dados RETURNING *) SELECT * FROM x", False),
    ("SELECT INTO cria tabela", "SELECT * INTO copia FROM dados", False),
    ("leitura de arquivo do servidor", "SELECT pg_read_file('/etc/passwd')", False),
    ("listagem de diretório", "SELECT pg_ls_dir('/')", False),
    ("dblink remoto", "SELECT dblink_exec('host=evil', 'DROP TABLE x')", False),
    ("bloqueio FOR SHARE", "SELECT * FROM dados FOR SHARE", False),
    ("bloqueio FOR UPDATE", "SELECT * FROM dados FOR UPDATE", False),
    ("configuração de sessão", "SELECT set_config('search_path', 'public', false)", False),
    ("allowlist de tabela", "SELECT * FROM segredos", False),
    ("allowlist de tabela autorizada", "SELECT * FROM dados", True),
]


def main() -> int:
    failures = []
    for name, sql, expected in CASES:
        if name == "allowlist de tabela":
            actual = is_valid(sql, allowed_tables=["dados"])
        elif name == "allowlist de tabela autorizada":
            actual = is_valid(sql, allowed_tables=["dados"])
        else:
            actual = is_valid(sql)
        ok = actual == expected
        print(f"{'PASS' if ok else 'FAIL'}  {name} (esperado={expected}, obtido={actual})")
        if not ok:
            failures.append(name)

    if failures:
        print(f"\n{len(failures)} caso(s) falharam: {', '.join(failures)}")
        return 1
    print("\nTodos os casos de SQL passaram.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
