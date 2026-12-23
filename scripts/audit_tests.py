#!/usr/bin/env python3
"""
DATA AI AGENT — Suíte automatizada de testes dos motores Python e salvaguardas de segurança.
Testa: CSV, XLSX, leitura/identificação de colunas, limpeza/reset, SQL seguro,
SSRF/IPv6-mapped, sandbox AST/timeout, ferramentas analíticas, BI (8 gráficos + filtros)
e exportação de relatórios executivos (PDF vetorial + Excel com gráficos nativos).
"""

import json
import math
import os
import re
import subprocess
import sys
import tempfile
import unittest

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY_DIR = os.path.join(ROOT, "python")


def run_py(script: str, args: list, payload: dict, timeout: int = 30):
    proc = subprocess.run(
        ["python3", os.path.join(PY_DIR, script), *args],
        input=json.dumps(payload, ensure_ascii=False),
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    return proc.returncode, proc.stdout, proc.stderr


class TestDataAiAgentEngines(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="dataai_audit_")
        cls.td = cls.tmp.name

        # CSV realista com separador ';', duplicata, nulo, espaço extra e outlier
        cls.csv_raw = os.path.join(cls.td, "vendas_raw.csv")
        rows = [
            "data;categoria;regiao;receita;quantidade;desconto",
            "2026-01-10; Software ;Sudeste;1200.50;10;0.05",
            "2026-01-15;Software;Sul;850.00;7;0.10",
            "2026-02-05;Serviços;Sudeste;640.00;4;0.00",
            "2026-02-20;Consultoria;Nordeste;1500.00;5;0.08",
            "2026-03-01;Software;Sudeste;1850.00;12;0.05",
            "2026-03-10;Serviços;Sul;720.00;6;0.02",
            "2026-03-10;Serviços;Sul;720.00;6;0.02",  # duplicata
            "2026-04-04;Software;Nordeste;;8;0.05",     # nulo
            "2026-04-18;Consultoria;Sudeste;2100.00;9;0.12",
            "2026-05-09;Software;Sudeste;19500.00;50;0.01",  # outlier claro
            "2026-05-22;Serviços;Nordeste;910.00;5;0.03",
            "2026-06-14;Consultoria;Sul;1340.00;6;0.07",
        ]
        with open(cls.csv_raw, "w", encoding="utf-8") as f:
            f.write("\n".join(rows))

        # Excel multi-aba
        cls.xlsx_raw = os.path.join(cls.td, "vendas_multi.xlsx")
        wb = openpyxl.Workbook()
        ws1 = wb.active
        ws1.title = "Vendas"
        ws1.append(["data", "categoria", "regiao", "receita", "quantidade"])
        ws1.append(["2026-01-10", "Software", "Sudeste", 1200.5, 10])
        ws1.append(["2026-02-12", "Serviços", "Sul", 850.0, 5])
        ws1.append(["2026-03-20", "Consultoria", "Nordeste", 1400.0, 7])
        ws2 = wb.create_sheet("Metas")
        ws2.append(["regiao", "meta"])
        ws2.append(["Sudeste", 5000])
        ws2.append(["Sul", 3000])
        wb.save(cls.xlsx_raw)

        cls.ds_dir = os.path.join(cls.td, "ds_csv")
        os.makedirs(cls.ds_dir, exist_ok=True)
        cls.current_csv = os.path.join(cls.ds_dir, "current.csv")
        cls.original_csv = os.path.join(cls.ds_dir, "original.csv")

        rc, out, err = run_py(
            "data_processor.py",
            ["--action", "ingest"],
            {
                "rawPath": cls.csv_raw,
                "ext": ".csv",
                "originalCsv": cls.original_csv,
                "currentCsv": cls.current_csv,
            },
        )
        assert rc == 0, f"Ingest CSV failed: {err or out}"
        cls.ingest_csv = json.loads(out)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_01_csv_ingest_and_column_detection(self):
        self.assertTrue(self.ingest_csv["ok"])
        prof = self.ingest_csv["profile"]
        self.assertEqual(prof["rowCount"], 12)
        self.assertEqual(prof["columnCount"], 6)
        col_names = [c["name"] for c in prof["columns"]]
        self.assertIn("receita", col_names)
        self.assertIn("categoria", col_names)
        self.assertEqual(prof["duplicateRowCount"], 1)
        self.assertGreaterEqual(prof["totalNullCount"], 1)

    def test_02_excel_multisheet_ingest(self):
        xlsx_dir = os.path.join(self.td, "ds_xlsx")
        os.makedirs(xlsx_dir, exist_ok=True)
        rc, out, err = run_py(
            "data_processor.py",
            ["--action", "ingest"],
            {
                "rawPath": self.xlsx_raw,
                "ext": ".xlsx",
                "originalCsv": os.path.join(xlsx_dir, "original.csv"),
                "currentCsv": os.path.join(xlsx_dir, "current.csv"),
            },
        )
        self.assertEqual(rc, 0, err or out)
        data = json.loads(out)
        self.assertTrue(data["ok"])
        self.assertEqual(data["profile"]["rowCount"], 3)
        self.assertEqual(sorted(data["profile"]["sheetNames"]), ["Metas", "Vendas"])

    def test_03_transform_preview_apply_and_reset(self):
        plan = {
            "removeDuplicates": True,
            "duplicateKeep": "first",
            "trimStrings": True,
            "missingStrategies": {"receita": {"action": "median"}},
            "typeCasts": {},
        }
        rc, out, err = run_py(
            "data_processor.py",
            ["--action", "preview_transform"],
            {"currentCsv": self.current_csv, "plan": plan},
        )
        self.assertEqual(rc, 0, err or out)
        prev = json.loads(out)
        self.assertTrue(prev["ok"])
        self.assertEqual(prev["after"]["rowCount"], 11)
        self.assertEqual(prev["after"]["totalNullCount"], 0)

        # Apply
        rc, out, err = run_py(
            "data_processor.py",
            ["--action", "apply_transform"],
            {"currentCsv": self.current_csv, "plan": plan},
        )
        self.assertEqual(rc, 0, err or out)
        applied = json.loads(out)
        self.assertEqual(applied["profile"]["rowCount"], 11)
        self.assertEqual(applied["profile"]["duplicateRowCount"], 0)

        # Reset back to original? Keep cleaned copy for subsequent tests or reset in clean temp dir
        rc, out, err = run_py(
            "data_processor.py",
            ["--action", "reset_original"],
            {"datasetDir": self.ds_dir, "currentCsv": self.current_csv, "originalCsv": self.original_csv},
        )
        self.assertEqual(rc, 0, err or out)
        reset_data = json.loads(out)
        self.assertEqual(reset_data["profile"]["rowCount"], 12)

    def test_04_sql_engine_readonly_and_blocking(self):
        rc, out, err = run_py(
            "sql_engine.py",
            [],
            {
                "action": "query",
                "currentCsv": self.current_csv,
                "sql": "SELECT TRIM(categoria) AS cat, COUNT(*) AS qtd FROM dados GROUP BY TRIM(categoria) ORDER BY qtd DESC",
            },
        )
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)
        self.assertTrue(res["ok"])
        self.assertEqual(res["rowCount"], 3)

        # Must block destructive & multi-statement SQL
        for bad_sql in [
            "DROP TABLE dados",
            "DELETE FROM dados WHERE 1=1",
            "SELECT * FROM dados; DROP TABLE dados",
            "PRAGMA table_info(dados)",
        ]:
            rc, out, err = run_py(
                "sql_engine.py",
                [],
                {"action": "query", "currentCsv": self.current_csv, "sql": bad_sql},
            )
            self.assertNotEqual(rc, 0, f"Should have blocked: {bad_sql}")

    def test_05_db_engine_ssrf_and_validation(self):
        sys.path.insert(0, PY_DIR)
        import db_engine  # noqa: E402

        for host in ["127.0.0.1", "localhost", "169.254.169.254", "10.0.0.1", "::ffff:127.0.0.1"]:
            with self.assertRaises(ValueError, msg=f"SSRF check failed for {host}"):
                db_engine.validate_external_host(host)

        # Allowed tables enforcement
        v_bad = db_engine.validate_sql_query(
            "SELECT * FROM segredos LIMIT 5",
            allow_only_select=True,
            allowed_tables=["vendas"],
        )
        self.assertFalse(v_bad["valid"])

        v_ok = db_engine.validate_sql_query(
            "SELECT * FROM vendas WHERE regiao = :reg LIMIT 10",
            allow_only_select=True,
            allowed_tables=["vendas"],
        )
        self.assertTrue(v_ok["valid"])
        self.assertEqual(v_ok["params"], ["reg"])

        v_sleep = db_engine.validate_sql_query("SELECT PG_SLEEP(10)", allow_only_select=True)
        self.assertFalse(v_sleep["valid"])

    def test_06_python_sandbox_execution_ast_and_timeout(self):
        code = (
            "media = df['receita'].dropna().mean()\n"
            "result_metric('Receita Média', f'{media:.2f}')\n"
            "grp = df.groupby('categoria', as_index=False)['receita'].sum()\n"
            "result_table(grp, title='Receita por Categoria')\n"
            "result_chart(grp, x='categoria', y='receita', chart_type='bar', title='Barras')\n"
            "print('SANDBOX_REAL_OK')"
        )
        rc, out, err = run_py(
            "python_sandbox.py",
            [],
            {"action": "execute", "code": code, "currentCsv": self.current_csv, "timeoutSec": 8},
        )
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)
        self.assertTrue(res["ok"])
        self.assertIn("SANDBOX_REAL_OK", res["stdout"])
        self.assertEqual(len(res["tables"]), 1)
        self.assertEqual(len(res["charts"]), 1)
        self.assertEqual(len(res["metrics"]), 1)

        # Security blocks
        for bad_code in [
            "import os\nprint(os.listdir('.'))",
            "open('/etc/passwd').read()",
            "df.to_csv('x.csv')",
            "df.query('receita > 0')",
            "x = ().__class__.__bases__",
        ]:
            rc, out, err = run_py(
                "python_sandbox.py",
                [],
                {"action": "execute", "code": bad_code, "currentCsv": self.current_csv, "timeoutSec": 5},
            )
            self.assertEqual(rc, 0, err)
            res = json.loads(out)
            self.assertTrue(res.get("blocked"), f"Should block: {bad_code} -> {res}")

        # Infinite loop clean timeout
        rc, out, err = run_py(
            "python_sandbox.py",
            [],
            {"action": "execute", "code": "while True:\n    pass", "currentCsv": self.current_csv, "timeoutSec": 2},
            timeout=15,
        )
        self.assertEqual(rc, 0, err)
        res = json.loads(out)
        self.assertFalse(res["ok"])
        self.assertIn("tempo", res.get("error", "").lower())

    def test_07_analytics_tools_suite(self):
        rc, out, err = run_py(
            "analytics_tools.py",
            ["--tool", "statistical_suite"],
            {"currentCsv": self.current_csv, "arguments": {"column": "receita"}},
        )
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)
        self.assertTrue(res["ok"])
        self.assertIn("mean", res["result"])
        self.assertIn("anomalies", res["result"])
        self.assertGreaterEqual(res["result"]["anomalies"]["iqrCount"], 1)

    def test_08_bi_engine_overview_filters_and_8_chart_types(self):
        rc, out, err = run_py(
            "bi_engine.py",
            ["--action", "overview"],
            {"currentCsv": self.current_csv, "filters": {"category": "Software"}},
        )
        self.assertEqual(rc, 0, err or out)
        ov = json.loads(out)
        self.assertTrue(ov["ok"])
        self.assertIn("result", ov)
        self.assertTrue(isinstance(ov["result"], dict))

        for chart_type, spec in [
            ("bar", {"xCol": "categoria", "yCol": "receita", "agg": "sum"}),
            ("line", {"xCol": "__period__", "yCol": "receita", "agg": "sum"}),
            ("pie", {"xCol": "regiao", "yCol": "receita", "agg": "sum"}),
            ("scatter", {"xCol": "quantidade", "yCol": "receita"}),
            ("histogram", {"yCol": "receita"}),
            ("area", {"xCol": "__period__", "yCol": "receita", "agg": "sum"}),
            ("heatmap", {"xCol": "categoria", "seriesCol": "regiao", "yCol": "receita", "agg": "sum"}),
            ("comparison", {"xCol": "categoria", "seriesCol": "regiao", "yCol": "receita", "agg": "sum"}),
        ]:
            rc, out, err = run_py(
                "bi_engine.py",
                ["--action", "chart"],
                {"currentCsv": self.current_csv, "spec": {"chartType": chart_type, **spec}, "filters": {}},
            )
            self.assertEqual(rc, 0, f"BI {chart_type} failed: {err or out}")
            data = json.loads(out)
            self.assertTrue(data["ok"], f"BI {chart_type} returned ok=False: {data}")

    def test_09_bi_decompose_root_cause_closure(self):
        csv_path = os.path.join(self.td, "causa_raiz.csv")
        rows = [
            "data,categoria,regiao,receita,quantidade",
            "2026-01-15,A,Sudeste,100,10",
            "2026-01-16,B,Sudeste,200,20",
            "2026-01-17,C,Sul,300,30",
            "2026-02-15,A,Sudeste,100,10",
            "2026-02-16,B,Sudeste,50,5",
            "2026-02-17,C,Sul,300,30",
        ]
        with open(csv_path, "w", encoding="utf-8") as f:
            f.write("\n".join(rows))

        payload = {
            "currentCsv": csv_path,
            "comparisonPeriod": "2026-01",
            "targetPeriod": "2026-02",
            "config": {"metricCol": "receita", "dateCol": "data", "dimensionCol": "categoria", "agg": "sum"},
            "filters": {},
        }
        rc, out, err = run_py("bi_engine.py", ["--action", "decompose"], payload)
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)["result"]

        self.assertEqual(res["dimension"], "categoria")
        self.assertAlmostEqual(res["baseTotal"], 600.0)
        self.assertAlmostEqual(res["targetTotal"], 450.0)
        self.assertAlmostEqual(res["delta"], -150.0)
        self.assertTrue(res["closure"]["closes"])
        self.assertLessEqual(abs(res["closure"]["residual"]), 1e-6)
        self.assertEqual(res["contributions"][0]["label"], "B")
        self.assertAlmostEqual(res["contributions"][0]["delta"], -150.0)
        self.assertEqual(res["waterfall"][-1]["type"], "total")
        self.assertAlmostEqual(res["waterfall"][-1]["end"], 450.0)

        # Efeito volume plantado: a queda de B vem da quantidade, com preço constante
        vol_payload = {
            **payload,
            "config": {**payload["config"], "volumeCol": "quantidade"},
        }
        rc, out, err = run_py("bi_engine.py", ["--action", "decompose"], vol_payload)
        self.assertEqual(rc, 0, err or out)
        vol_res = json.loads(out)["result"]
        top = vol_res["contributions"][0]
        self.assertEqual(top["label"], "B")
        self.assertAlmostEqual(top["volumeEffect"], -150.0)
        self.assertAlmostEqual(top["priceEffect"], 0.0)

        # Média: efeito taxa fecha com a variação da média (600/3 -> 450/3)
        mean_payload = {**payload, "config": {**payload["config"], "agg": "mean"}}
        rc, out, err = run_py("bi_engine.py", ["--action", "decompose"], mean_payload)
        self.assertEqual(rc, 0, err or out)
        mean_res = json.loads(out)["result"]
        self.assertAlmostEqual(mean_res["baseTotal"], 200.0)
        self.assertAlmostEqual(mean_res["targetTotal"], 150.0)
        self.assertAlmostEqual(mean_res["delta"], -50.0)
        self.assertTrue(mean_res["closure"]["closes"])
        b_item = next(c for c in mean_res["contributions"] if c["label"] == "B")
        self.assertAlmostEqual(b_item["rateEffect"], -50.0)
        self.assertAlmostEqual(b_item["mixEffect"], 0.0)

        # Período inexistente deve falhar explicitamente
        rc, out, err = run_py(
            "bi_engine.py",
            ["--action", "decompose"],
            {**payload, "comparisonPeriod": "2025-12"},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("não encontrado", err)

    def test_10_bi_insights_deterministic_evidence(self):
        payload = {"currentCsv": self.current_csv, "config": {}, "filters": {}}
        rc, out, err = run_py("bi_engine.py", ["--action", "insights"], payload)
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)["result"]

        ids = [i["id"] for i in res["insights"]]
        for expected in ("quality", "variation", "outliers", "concentration"):
            self.assertIn(expected, ids)
        for insight in res["insights"]:
            self.assertTrue(insight["facts"])
            self.assertIn("method", insight["evidence"])
            self.assertTrue(insight["statement"])
        self.assertEqual(len(res["suggestedQuestions"]), 5)
        for q in res["suggestedQuestions"]:
            self.assertTrue(q["question"])
            self.assertTrue(q["anchors"]["columns"])
        self.assertTrue(any("Sazonalidade exige" in l for l in res["limitations"]))

        # Determinístico: mesma base, mesma saída
        rc, out2, err = run_py("bi_engine.py", ["--action", "insights"], payload)
        self.assertEqual(rc, 0, err or out2)
        self.assertEqual(res, json.loads(out2)["result"])

    def test_11_bi_scenario_what_if_estimates_and_refusals(self):
        csv_path = os.path.join(self.td, "cenarios.csv")
        rows = ["data,categoria,regiao,receita,quantidade,cliente"]
        for m in range(24):
            price = 100 + 15 * math.sin(m / 2.0)
            qty = 1000 * (price / 100.0) ** -0.5
            revenue = price * qty
            rows.append(
                f"{2024 + m // 12}-{m % 12 + 1:02d}-15,Soft,Sudeste,{revenue:.4f},{qty:.4f},C{m % 5 + 1}"
            )
        with open(csv_path, "w", encoding="utf-8") as f:
            f.write("\n".join(rows))

        payload = {
            "currentCsv": csv_path,
            "config": {"metricCol": "receita", "dateCol": "data", "quantityCol": "quantidade", "model": "trend"},
            "filters": {},
            "scenarios": [
                {"type": "price_change", "pct": 10},
                {"type": "top_clients_loss", "count": 2},
            ],
        }
        rc, out, err = run_py("bi_engine.py", ["--action", "scenario"], payload)
        self.assertEqual(rc, 0, err or out)
        res = json.loads(out)["result"]

        self.assertEqual(res["model"]["periodsUsed"], 24)
        self.assertIsNotNone(res["backtest"]["mapePct"])
        self.assertEqual(len(res["historicalDataUsed"]["series"]), 24)

        price_scn = next(s for s in res["scenarios"] if s["type"] == "price_change")
        self.assertTrue(price_scn["available"])
        self.assertTrue(price_scn["isEstimate"])
        est = next(a for a in price_scn["assumptions"] if a["source"] == "estimated")
        self.assertAlmostEqual(est["value"], -0.5, delta=0.05)
        self.assertAlmostEqual(price_scn["multiplier"], 1.1 ** 0.5, delta=0.01)
        lo, hi = price_scn["simulatedScenario"]["interval95Approx"]
        self.assertLessEqual(lo, price_scn["simulatedScenario"]["value"])
        self.assertGreaterEqual(hi, price_scn["simulatedScenario"]["value"])

        client_scn = next(s for s in res["scenarios"] if s["type"] == "top_clients_loss")
        self.assertTrue(client_scn["available"])
        self.assertLess(client_scn["multiplier"], 1.0)
        self.assertGreater(client_scn["assumptions"][0]["sharePct"], 0)

        # Sem coluna de quantidade: preço recusado com motivo, perda de clientes ainda disponível
        no_qty = {**payload, "config": {k: v for k, v in payload["config"].items() if k != "quantityCol"}}
        rc, out, err = run_py("bi_engine.py", ["--action", "scenario"], no_qty)
        self.assertEqual(rc, 0, err or out)
        res2 = json.loads(out)["result"]
        price2 = next(s for s in res2["scenarios"] if s["type"] == "price_change")
        self.assertFalse(price2["available"])
        self.assertIn("quantidade", price2["reason"])

        # Histórico curto: recusa honesta
        short_csv = os.path.join(self.td, "curto.csv")
        with open(short_csv, "w", encoding="utf-8") as f:
            f.write("data,receita\n2026-01-15,10\n2026-02-15,12\n2026-03-15,11\n")
        rc, out, err = run_py(
            "bi_engine.py",
            ["--action", "scenario"],
            {"currentCsv": short_csv, "config": {"metricCol": "receita", "dateCol": "data"}, "scenarios": [{"type": "top_clients_loss", "count": 1}]},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("pelo menos", err)

    def test_12_report_exporter_pdf_and_xlsx(self):
        sample_report = {
            "id": "rep_audit",
            "title": "Relatório de Auditoria — Vendas",
            "category": "Auditoria",
            "author": "DATA AI AGENT",
            "analysisDateLabel": "20/12/2026 às 17:00",
            "datasetName": "vendas_raw.csv",
            "datasetInfo": {
                "name": "vendas_raw.csv",
                "sourceType": "csv",
                "sizeLabel": "1 KB",
                "rowCount": 12,
                "columnCount": 6,
                "qualityScore": 91.2,
            },
            "confidenceLevel": "limitada",
            "dataLimitations": "Amostra de auditoria com apenas 12 registros e 1 valor nulo.",
            "executiveSummary": "Análise automatizada de ponta a ponta sobre dados reais de auditoria.",
            "metrics": [
                {"label": "Registros", "value": "12", "delta": "6 colunas"},
                {"label": "Qualidade", "value": "91,2%", "delta": "1 nulo"},
            ],
            "tables": [
                {
                    "title": "Receita por Categoria",
                    "columns": ["Categoria", "Receita", "Participação"],
                    "rows": [["Software", 23400, "74,2%"], ["Consultoria", 4940, "15,7%"]],
                }
            ],
            "charts": {
                "categoryBar": {
                    "title": "Receita por Categoria",
                    "primaryLabel": "Receita",
                    "data": [{"label": "Software", "primary": 23400}, {"label": "Consultoria", "primary": 4940}],
                },
                "trend": {
                    "title": "Evolução Mensal",
                    "primaryLabel": "Receita",
                    "data": [{"label": "2026-01", "primary": 2050.5}, {"label": "2026-02", "primary": 2140.0}],
                },
                "regionPie": {
                    "title": "Distribuição Regional",
                    "primaryLabel": "Receita",
                    "data": [{"label": "Sudeste", "primary": 25290.5}, {"label": "Sul", "primary": 3630.0}],
                },
            },
            "comparisonsSummary": "Software lidera sobre Consultoria.",
            "trendsSummary": "Crescimento observado entre janeiro e fevereiro.",
            "anomaliesSummary": "1 outlier identificado na coluna receita.",
            "anomalies": {"samples": [{"rowIndex": 9, "label": "Software", "date": "2026-05-09", "value": 19500, "zScore": 3.0, "direction": "acima"}]},
            "keyFindings": ["Software concentra a maior parcela da amostra."],
            "conclusions": "Por se tratar de uma amostra pequena, os resultados são preliminares.",
            "recommendations": ["Ampliar o período histórico antes de decisões estratégicas."],
        }
        pdf_path = os.path.join(self.td, "audit.pdf")
        xlsx_path = os.path.join(self.td, "audit.xlsx")

        rc, out, err = run_py("report_exporter.py", ["--format", "pdf", "--output", pdf_path], sample_report)
        self.assertEqual(rc, 0, err or out)
        with open(pdf_path, "rb") as f:
            pdf_bytes = f.read()
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreaterEqual(len(re.findall(rb"/Type\s*/Page\b(?!s)", pdf_bytes)), 2)

        rc, out, err = run_py("report_exporter.py", ["--format", "xlsx", "--output", xlsx_path], sample_report)
        self.assertEqual(rc, 0, err or out)
        wb = openpyxl.load_workbook(xlsx_path)
        self.assertEqual(wb.sheetnames, ["Resumo Executivo", "Tabelas e Comparativos", "Tendências", "Anomalias"])
        self.assertEqual(len(wb["Tabelas e Comparativos"]._charts), 1)
        self.assertEqual(len(wb["Tendências"]._charts), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
