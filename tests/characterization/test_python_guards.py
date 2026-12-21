#!/usr/bin/env python3
"""
Testes reais (100% stdlib) para sql_guard.py e sandbox_guard.py — Fase 2.
Executam diretamente no Python 3.11+ sem exigir pandas/numpy/scipy.
"""

import os
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PYTHON_DIR = os.path.join(ROOT, "python")
if PYTHON_DIR not in sys.path:
    sys.path.insert(0, PYTHON_DIR)

import sandbox_guard  # noqa: E402
import sql_guard  # noqa: E402


class SqlGuardTests(unittest.TestCase):
    def test_blocks_implicit_comma_join_outside_allowlist(self):
        res = sql_guard.validate_sql_query(
            "SELECT * FROM public.vendas, public.segredos WHERE vendas.id = segredos.id",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertFalse(res["valid"])
        self.assertIn("public.segredos", res["tables"])
        self.assertTrue(any("public.segredos" in e for e in res["errors"]))

        res_after_join = sql_guard.validate_sql_query(
            "SELECT * FROM public.vendas v LEFT JOIN public.clientes c ON COALESCE(v.cid, 0) = c.id, public.segredos s",
            allow_only_select=True,
            allowed_tables=["public.vendas", "public.clientes"],
        )
        self.assertFalse(res_after_join["valid"])
        self.assertEqual(res_after_join["tables"], ["public.vendas", "public.clientes", "public.segredos"])

        res_after_sub = sql_guard.validate_sql_query(
            "SELECT * FROM (SELECT id FROM public.vendas) x, public.segredos s",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertFalse(res_after_sub["valid"])
        self.assertIn("public.segredos", res_after_sub["tables"])

    def test_blocks_only_table_and_subquery_bypass(self):
        res_only = sql_guard.validate_sql_query(
            "SELECT * FROM ONLY public.folha LIMIT 10",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertFalse(res_only["valid"])
        self.assertIn("public.folha", res_only["tables"])

        res_sub = sql_guard.validate_sql_query(
            "SELECT * FROM (SELECT id FROM public.senhas) sub LIMIT 5",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertFalse(res_sub["valid"])
        self.assertIn("public.senhas", res_sub["tables"])

    def test_cte_and_extract_from_do_not_cause_false_positives(self):
        sql = """
        WITH resumo AS (
            SELECT EXTRACT(MONTH FROM data_venda) AS mes, total
            FROM public.vendas
        )
        SELECT mes, SUM(total) AS soma FROM resumo GROUP BY mes
        """
        res = sql_guard.validate_sql_query(
            sql,
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertTrue(res["valid"], f"erros inesperados: {res['errors']}")
        self.assertEqual(res["tables"], ["public.vendas"])

    def test_dollar_quoted_strings_and_nested_comments(self):
        # String dollar-quoted segura contendo ';' e 'DROP' não deve gerar falso positivo
        safe_res = sql_guard.validate_sql_query(
            "SELECT $tag$texto; DROP TABLE vendas$tag$ AS nota FROM public.vendas LIMIT 1",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertTrue(safe_res["valid"], f"erros inesperados: {safe_res['errors']}")

        # Comentário de bloco aninhado contendo tentativa de injeção após fechamento
        bypass_res = sql_guard.validate_sql_query(
            "SELECT 1 /* externo /* interno */ fim_interno */ FROM public.vendas; DROP TABLE vendas",
            allow_only_select=True,
            allowed_tables=["public.vendas"],
        )
        self.assertFalse(bypass_res["valid"])

        # Dollar-quote fechada antes de comando real deve bloquear o comando real
        real_attack = sql_guard.validate_sql_query(
            "SELECT $$ok$$; DELETE FROM public.vendas",
            allow_only_select=True,
        )
        self.assertFalse(real_attack["valid"])

    def test_reduces_false_positives_for_literals_quoted_idents_and_aliases(self):
        sql = """
        SELECT
            'delete' AS acao,
            ';' AS sep,
            v."delete" AS col_quoted,
            v.replace AS col_after_dot,
            v.valor AS analyze
        FROM public.vendas v
        LIMIT 10
        """
        res = sql_guard.validate_sql_query(sql, allow_only_select=True, allowed_tables=["public.vendas"])
        self.assertTrue(res["valid"], f"erros inesperados: {res['errors']}")

    def test_blocks_dangerous_commands_and_functions(self):
        bad_queries = [
            "DELETE FROM vendas",
            "UPDATE vendas SET valor = 0",
            "SELECT 1; DROP TABLE vendas",
            "SELECT pg_sleep(10)",
            "SELECT lo_import('/etc/passwd')",
            "COPY vendas TO PROGRAM 'id'",
            "ANALYZE vendas",
            "EXPLAIN ANALYZE DELETE FROM vendas",
        ]
        for q in bad_queries:
            res = sql_guard.validate_sql_query(q, allow_only_select=True)
            self.assertFalse(res["valid"], f"deveria bloquear: {q}")

        # EXPLAIN ANALYZE em SELECT puro é permitido
        explain_ok = sql_guard.validate_sql_query(
            "EXPLAIN ANALYZE SELECT id FROM vendas LIMIT 5",
            allow_only_select=True,
        )
        self.assertTrue(explain_ok["valid"], f"erros inesperados: {explain_ok['errors']}")

    def test_always_blocked_even_when_readonly_false(self):
        for q in ["DROP DATABASE prod", "ALTER SYSTEM SET log_statement = 'all'", "SELECT lo_export(1, '/tmp/x')"]:
            res = sql_guard.validate_sql_query(q, allow_only_select=False)
            self.assertFalse(res["valid"], f"sempre deveria bloquear: {q}")

    def test_extract_bind_params_ignores_pg_casts(self):
        res = sql_guard.validate_sql_query(
            "SELECT valor::numeric FROM vendas WHERE data >= :inicio AND regiao = :regiao",
            allow_only_select=True,
        )
        self.assertTrue(res["valid"])
        self.assertEqual(res["params"], ["inicio", "regiao"])

    def test_validate_readonly_sql_wrapper(self):
        out = sql_guard.validate_readonly_sql("SELECT 'delete' FROM dados;")
        self.assertEqual(out, "SELECT 'delete' FROM dados")
        with self.assertRaises(ValueError):
            sql_guard.validate_readonly_sql("DROP TABLE dados")


class SandboxGuardTests(unittest.TestCase):
    def test_allows_safe_data_analysis_code(self):
        code = """
import numpy as np
import pandas as pd
from scipy import stats

resumo = df.groupby("categoria")["valor"].agg(["count", "mean", "sum"])
corr, p = stats.pearsonr(df["x"], df["y"])
result_metric("Correlação", corr)
result_table(resumo, "Resumo")
"""
        violations = sandbox_guard.audit_code_ast(code)
        self.assertEqual(violations, [])

    def test_blocks_scipy_io_numpy_ctypeslib_pandas_io_and_re(self):
        bad_snippets = [
            "import scipy.io",
            "from scipy import io",
            "from scipy.io import savemat",
            "import numpy.ctypeslib",
            "from numpy import ctypeslib",
            "np.ctypeslib.load_library('libc.so', '.')",
            "import pandas.io",
            "from pandas import io",
            "import re",
            "from scipy import *",
        ]
        for snippet in bad_snippets:
            violations = sandbox_guard.audit_code_ast(snippet)
            self.assertTrue(len(violations) > 0, f"deveria bloquear: {snippet}")

    def test_blocks_system_file_eval_and_dunders(self):
        bad_snippets = [
            "import os",
            "import subprocess",
            "import socket",
            "open('/etc/passwd').read()",
            "eval('1+1')",
            "exec('x=1')",
            "x = ().__class__.__bases__",
            "df.to_csv('/tmp/out.csv')",
            "df.query('valor > 0')",
        ]
        for snippet in bad_snippets:
            violations = sandbox_guard.audit_code_ast(snippet)
            self.assertTrue(len(violations) > 0, f"deveria bloquear: {snippet}")

    def test_allows_version_metadata_but_keeps_other_dunders_blocked(self):
        allowed = sandbox_guard.audit_code_ast(
            "import pandas as pd\nresult_metric('pandas', pd.__version__)"
        )
        self.assertEqual(allowed, [])
        for snippet in ("x = ().__class__.__bases__", "x.__globals__", "x._private"):
            violations = sandbox_guard.audit_code_ast(snippet)
            self.assertTrue(len(violations) > 0, f"deveria bloquear: {snippet}")

    def test_is_module_allowed(self):
        self.assertTrue(sandbox_guard.is_module_allowed("pandas"))
        self.assertTrue(sandbox_guard.is_module_allowed("scipy.stats"))
        self.assertFalse(sandbox_guard.is_module_allowed("scipy.io"))
        self.assertFalse(sandbox_guard.is_module_allowed("numpy.ctypeslib"))
        self.assertFalse(sandbox_guard.is_module_allowed("pandas.io.sql"))
        self.assertFalse(sandbox_guard.is_module_allowed("re"))
        self.assertFalse(sandbox_guard.is_module_allowed("math", level=1))


if __name__ == "__main__":
    unittest.main()
