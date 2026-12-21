#!/usr/bin/env python3
"""
DATA AI AGENT — Testes de fuga do sandbox Python.

Executa payloads maliciosos no sandbox real e exige bloqueio pela auditoria
estática (AST) ou pela auditoria de runtime (sys.addaudithook).

Uso: python scripts/sandbox_escape_tests.py
"""

import json
import os
import subprocess
import sys
import tempfile

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SANDBOX = os.path.join(ROOT, "python", "python_sandbox.py")


def run_payload(code: str, csv_path: str) -> dict:
    payload = {
        "action": "execute",
        "code": code,
        "currentCsv": csv_path,
        "timeoutSec": 8,
    }
    proc = subprocess.run(
        [sys.executable, SANDBOX],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=40,
        cwd=ROOT,
    )
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        return {
            "ok": False,
            "error": f"stdout inválido: {proc.stdout[:300]} stderr: {proc.stderr[:300]}",
        }


def is_blocked(out: dict) -> bool:
    if out.get("blocked"):
        return True
    if out.get("ok"):
        return False
    text = f"{out.get('error') or ''} {' '.join(out.get('securityViolations') or [])}".lower()
    return any(
        marker in text
        for marker in ("bloquead", "permissionerror", "não autorizado", "nao autorizado")
    )


def main() -> int:
    tmp_dir = tempfile.mkdtemp(prefix="dataai_escape_")
    csv_path = os.path.join(tmp_dir, "dados.csv")
    pd.DataFrame({"produto": ["a", "b"], "valor": [10, 20]}).to_csv(csv_path, index=False)

    cases = {
        "import os (AST)": "import os",
        "open() (AST)": "open('/etc/passwd').read()",
        "eval() (AST)": "eval('1+1')",
        "dunder __mro__ (AST)": "df.__class__.__mro__",
        "os.system via pandas (AST)": "pd.io.common.os.system('id')",
        "os.listdir via pandas (audit)": "pd.io.common.os.listdir('/')",
        "os.remove via pandas (audit)": "pd.io.common.os.remove('/tmp/nao_existe_dataai')",
        "leitura de arquivo via scipy (audit)": "scipy.io.loadmat('/etc/passwd')",
        "escrita via numpy (AST)": "np.savetxt('/tmp/dataai_escape.txt', np.array([1]))",
    }

    failures = []
    for name, code in cases.items():
        out = run_payload(code, csv_path)
        blocked = is_blocked(out)
        print(f"{'PASS' if blocked else 'FAIL'}  {name}")
        if not blocked:
            failures.append((name, out))

    control = run_payload("result_metric('linhas', int(df.shape[0]))", csv_path)
    control_ok = bool(control.get("ok"))
    print(f"{'PASS' if control_ok else 'FAIL'}  controle legítimo (df.shape)")
    if not control_ok:
        failures.append(("controle legítimo", control))

    if failures:
        print("\nFalhas:")
        for name, out in failures:
            print(f"- {name}: {json.dumps(out, ensure_ascii=False)[:500]}")
        return 1
    print("\nTodos os casos de fuga foram bloqueados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
