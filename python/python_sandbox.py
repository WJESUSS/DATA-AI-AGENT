#!/usr/bin/env python3
"""
DATA AI AGENT — Sandbox isolado para execução REAL de análises Python (Pandas, NumPy, SciPy, statistics).
Segurança em camadas:
- Auditoria estática AST (allowlist estrita de imports, bloqueio de dunders e builtins perigosos).
- Limites do SO (RLIMIT_CPU, RLIMIT_FSIZE=0, RLIMIT_DATA, SIGALRM wall-clock).
- Bloqueio de rede em nível de socket (PermissionError).
- Diretório temporário efêmero vazio + zero acesso ao filesystem do servidor após carregar df em memória.
- Saída estruturada em JSON com stdout, tabelas, métricas, gráficos, tempo real e erros sanitizados.
"""

import builtins
import collections
import contextlib
import datetime
import decimal
import functools
import io
import itertools
import json
import math
import os
import resource
import shutil
import signal
import socket
import statistics
import sys
import tempfile
import time
import traceback
import warnings
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
import scipy
from scipy import stats

from sandbox_guard import (
    ALLOWED_ROOT_MODULES,
    FORBIDDEN_ATTR_NAMES,
    FORBIDDEN_IMPORT_NAMES,
    audit_code_ast,
    is_module_allowed,
)

warnings.filterwarnings("ignore")

MAX_STDOUT_CHARS = 64_000
MAX_TABLE_ROWS = 100
MAX_CHART_POINTS = 24
MAX_TIMEOUT_SEC = 12
MAX_DATA_MB = 512


def clean_val(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        f = float(v)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 6)
    if isinstance(v, (pd.Timestamp, datetime.datetime, datetime.date)):
        return v.isoformat()
    if isinstance(v, np.ndarray):
        return json.dumps([clean_val(x) for x in v.tolist()[:20]], ensure_ascii=False)
    if isinstance(v, (list, tuple, dict)):
        try:
            return json.dumps(v, ensure_ascii=False)
        except Exception:
            return str(v)
    try:
        if pd.isna(v):
            return None
    except Exception:
        pass
    return str(v)


def _blocked_network(*_args: Any, **_kwargs: Any) -> Any:
    raise PermissionError("Acesso à rede bloqueado no sandbox Python.")


_AUDIT_ACTIVE = {"on": False}

_BLOCKED_AUDIT_EVENTS = {
    "open",
    "os.system",
    "os.exec",
    "os.fork",
    "os.forkpty",
    "os.posix_spawn",
    "os.spawn",
    "os.kill",
    "os.putenv",
    "os.unsetenv",
    "subprocess.Popen",
    "ctypes.dlopen",
    "ctypes.dlsym",
    "ctypes.call_function",
    "socket.__new__",
    "socket.bind",
    "socket.connect",
    "socket.getaddrinfo",
    "socket.gethostbyname",
    "socket.sendto",
    "shutil.copyfile",
    "shutil.copymode",
    "shutil.copystat",
    "shutil.move",
    "shutil.rmtree",
    "pickle.find_class",
    "sys.addaudithook",
    "sys.setprofile",
    "sys.settrace",
    "builtins.input",
}

_BLOCKED_AUDIT_PREFIXES = (
    "os.",
    "socket.",
    "subprocess.",
    "ctypes.",
    "shutil.",
    "urllib.",
    "http.",
    "ftplib.",
    "smtplib.",
)


def _trusted_read_prefixes() -> tuple:
    """Diretórios de bibliotecas/SO cuja leitura é necessária para imports e operações normais."""
    candidates = {
        sys.prefix,
        sys.base_prefix,
        "/usr/share/zoneinfo",
        "/etc/localtime",
        os.path.dirname(os.path.abspath(__file__)),
    }
    candidates.update(entry for entry in sys.path if entry)
    resolved = set()
    for candidate in candidates:
        try:
            resolved.add(os.path.realpath(candidate))
        except Exception:
            continue
    return tuple(sorted(resolved))


_TRUSTED_READ_PREFIXES = _trusted_read_prefixes()


def _is_read_only_trusted_open(args: tuple) -> bool:
    """Permite apenas leitura de arquivos de bibliotecas/SO (imports lazy, pyc, tzdata).

    Escrita continua bloqueada em qualquer caminho e leitura de dados da aplicação
    (sessões, .env, etc.) permanece negada.
    """
    path = args[0] if args else None
    mode = args[1] if len(args) > 1 else None
    flags = args[2] if len(args) > 2 else 0
    if not isinstance(path, (str, bytes)):
        return False
    if isinstance(mode, str) and any(ch in mode for ch in "wax+"):
        return False
    write_flags = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND
    if isinstance(flags, int) and flags & write_flags:
        return False
    try:
        real = os.path.realpath(os.fsdecode(path))
    except Exception:
        return False
    return any(real == prefix or real.startswith(prefix + os.sep) for prefix in _TRUSTED_READ_PREFIXES)


def _sandbox_audit_hook(event: str, args: tuple) -> None:
    """Rede de segurança em runtime (não removível pelo código do usuário)."""
    if not _AUDIT_ACTIVE["on"]:
        return
    if event == "import":
        root = str(args[0] or "").split(".")[0]
        if root and root not in ALLOWED_ROOT_MODULES:
            raise PermissionError(f"Importação bloqueada pelo sandbox: {root}.")
        return
    if event == "open":
        if _is_read_only_trusted_open(args):
            return
        raise PermissionError("Operação bloqueada pelo sandbox: open.")
    if event in _BLOCKED_AUDIT_EVENTS or event.startswith(_BLOCKED_AUDIT_PREFIXES):
        raise PermissionError(f"Operação bloqueada pelo sandbox: {event}.")


def _install_audit_hook() -> None:
    sys.addaudithook(_sandbox_audit_hook)


def _safe_import(name: str, globals_: Any = None, locals_: Any = None, fromlist: Any = (), level: int = 0) -> Any:
    if not is_module_allowed(name, level):
        raise ImportError(f"Módulo '{name}' não autorizado no sandbox.")
    if fromlist:
        for item in fromlist:
            s_item = str(item)
            if (
                s_item == "*"
                or s_item in FORBIDDEN_IMPORT_NAMES
                or s_item in FORBIDDEN_ATTR_NAMES
                or not is_module_allowed(f"{name}.{s_item}", level)
            ):
                raise ImportError(f"Submódulo/símbolo '{name}.{s_item}' bloqueado no sandbox.")
    return builtins.__import__(name, globals_, locals_, fromlist, level)


def _build_safe_builtins() -> Dict[str, Any]:
    allowed = {
        "abs", "all", "any", "bool", "dict", "divmod", "enumerate", "filter",
        "float", "frozenset", "int", "isinstance", "issubclass", "iter", "len",
        "list", "map", "max", "min", "next", "pow", "print", "range", "repr",
        "reversed", "round", "set", "slice", "sorted", "str", "sum", "tuple",
        "zip", "True", "False", "None",
        "Exception", "ValueError", "TypeError", "KeyError", "IndexError",
        "ZeroDivisionError", "RuntimeError", "ArithmeticError",
    }
    safe = {k: getattr(builtins, k) for k in allowed if hasattr(builtins, k)}
    safe["__import__"] = _safe_import
    return safe


def _current_vm_size_bytes() -> int:
    try:
        with open("/proc/self/statm", "r", encoding="utf-8") as fh:
            pages = int(fh.read().split()[0])
        return pages * os.sysconf("SC_PAGE_SIZE")
    except Exception:
        return 0


def _apply_resource_limits(timeout_sec: int) -> None:
    try:
        usage = resource.getrusage(resource.RUSAGE_SELF)
        used_cpu = int(math.ceil(usage.ru_utime + usage.ru_stime))
        soft_cpu = used_cpu + timeout_sec + 1
        hard_cpu = used_cpu + timeout_sec + 3
        resource.setrlimit(resource.RLIMIT_CPU, (soft_cpu, hard_cpu))
    except Exception:
        pass
    try:
        # Bloqueia escrita de arquivos e core dumps em disco dentro do sandbox
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    except Exception:
        pass
    try:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    except Exception:
        pass
    try:
        # RLIMIT_AS cobre também alocações mmap (NumPy/Pandas) no Linux.
        # Soma ao espaço virtual atual para não interromper bibliotecas já carregadas.
        extra_bytes = MAX_DATA_MB * 1024 * 1024
        base_vm = _current_vm_size_bytes()
        limit_as = base_vm + extra_bytes if base_vm > 0 else extra_bytes * 2
        resource.setrlimit(resource.RLIMIT_AS, (limit_as, limit_as))
    except Exception:
        try:
            max_bytes = MAX_DATA_MB * 1024 * 1024
            resource.setrlimit(resource.RLIMIT_DATA, (max_bytes, max_bytes))
        except Exception:
            pass


def _df_to_table_dict(obj: Any, title: str) -> Dict[str, Any]:
    if isinstance(obj, pd.Series):
        df_obj = obj.reset_index()
        df_obj.columns = [str(c) for c in df_obj.columns]
    elif isinstance(obj, pd.DataFrame):
        df_obj = obj.copy()
        if df_obj.index.name is not None or not isinstance(df_obj.index, pd.RangeIndex):
            df_obj = df_obj.reset_index()
    elif isinstance(obj, list):
        df_obj = pd.DataFrame(obj)
    elif isinstance(obj, dict):
        df_obj = pd.DataFrame([obj])
    else:
        return {
            "title": title,
            "columns": ["Valor"],
            "rows": [[clean_val(obj)]],
            "truncated": False,
        }

    truncated = len(df_obj) > MAX_TABLE_ROWS
    sliced = df_obj.head(MAX_TABLE_ROWS)
    columns = [str(c) for c in sliced.columns]
    rows = [[clean_val(v) for v in row] for row in sliced.to_numpy().tolist()]
    return {
        "title": title,
        "columns": columns,
        "rows": rows,
        "rowCount": len(rows),
        "truncated": truncated,
    }


def _timeout_handler(_signum: int, _frame: Any) -> None:
    raise TimeoutError("Tempo máximo de execução do sandbox excedido.")


def run_sandbox(code: str, df_input: Optional[pd.DataFrame], timeout_sec: int) -> Dict[str, Any]:
    ast_errors = audit_code_ast(code)
    if ast_errors:
        return {
            "ok": False,
            "blocked": True,
            "error": "Código bloqueado pela auditoria de segurança do sandbox.",
            "securityViolations": ast_errors,
            "stdout": "",
            "tables": [],
            "charts": [],
            "metrics": [],
            "executionMs": 0,
        }

    bounded_timeout = max(1, min(int(timeout_sec or 8), MAX_TIMEOUT_SEC))
    tmp_dir = tempfile.mkdtemp(prefix="dataai_sbx_")
    orig_cwd = os.getcwd()
    stdout_buf = io.StringIO()

    captured_tables: List[Dict[str, Any]] = []
    captured_charts: List[Dict[str, Any]] = []
    captured_metrics: List[Dict[str, str]] = []

    def result_table(data_or_df: Any, title: str = "Tabela de resultados") -> None:
        if len(captured_tables) >= 5:
            return
        captured_tables.append(_df_to_table_dict(data_or_df, str(title)[:120]))

    def result_chart(
        data_or_df: Any,
        x: str,
        y: str,
        chart_type: str = "bar",
        title: str = "Visualização",
    ) -> None:
        if len(captured_charts) >= 3:
            return
        ct = chart_type if chart_type in ("bar", "area", "pie") else "bar"
        cdf = data_or_df.reset_index() if isinstance(data_or_df, pd.DataFrame) else pd.DataFrame(data_or_df)
        if x not in cdf.columns or y not in cdf.columns:
            raise ValueError(f"Colunas '{x}' ou '{y}' não encontradas para o gráfico.")
        points = []
        for _, row in cdf.head(MAX_CHART_POINTS).iterrows():
            val = clean_val(row[y])
            if isinstance(val, (int, float)):
                points.append({"label": str(clean_val(row[x]))[:24], "primary": float(val)})
        if ct == "pie" and len(points) > 6:
            ct = "bar"
        captured_charts.append(
            {
                "title": str(title)[:120],
                "chartType": ct,
                "primaryLabel": str(y)[:60],
                "data": points,
            }
        )

    def result_metric(label: str, value: Any) -> None:
        if len(captured_metrics) >= 8:
            return
        val = clean_val(value)
        if isinstance(val, float):
            val_str = f"{val:,.4f}".replace(",", "X").replace(".", ",").replace("X", ".").rstrip("0").rstrip(",")
        elif isinstance(val, int):
            val_str = f"{val:,}".replace(",", ".")
        else:
            val_str = str(val)
        captured_metrics.append({"label": str(label)[:80], "value": val_str})

    # Prepara ambiente de execução isolado
    safe_df = df_input.copy() if df_input is not None else pd.DataFrame()
    env_globals: Dict[str, Any] = {
        "__builtins__": _build_safe_builtins(),
        "df": safe_df,
        "pd": pd,
        "np": np,
        "scipy": scipy,
        "stats": stats,
        "statistics": statistics,
        "math": math,
        "datetime": datetime,
        "collections": collections,
        "itertools": itertools,
        "functools": functools,
        "decimal": decimal,
        "result_table": result_table,
        "result_chart": result_chart,
        "result_metric": result_metric,
    }

    # Salva referências originais e bloqueia rede
    orig_socket = socket.socket
    orig_create_conn = socket.create_connection
    orig_getaddrinfo = socket.getaddrinfo

    t0 = time.perf_counter()
    error_msg: Optional[str] = None
    try:
        os.chdir(tmp_dir)
        socket.socket = _blocked_network  # type: ignore
        socket.create_connection = _blocked_network  # type: ignore
        socket.getaddrinfo = _blocked_network  # type: ignore

        signal.signal(signal.SIGALRM, _timeout_handler)
        signal.alarm(bounded_timeout)
        _apply_resource_limits(bounded_timeout)
        _install_audit_hook()
        _AUDIT_ACTIVE["on"] = True

        compiled = compile(code, "<sandbox>", "exec")
        with contextlib.redirect_stdout(stdout_buf):
            exec(compiled, env_globals, env_globals)

        # Auto-captura variável 'resultado' ou 'result' se for DataFrame/Series
        if not captured_tables:
            for var_name in ("resultado", "result"):
                if var_name in env_globals and isinstance(env_globals[var_name], (pd.DataFrame, pd.Series)):
                    result_table(env_globals[var_name], title=f"Saída: {var_name}")
                    break
    except MemoryError:
        error_msg = f"Limite de memória do sandbox excedido ({MAX_DATA_MB} MB)."
    except TimeoutError as exc:
        error_msg = str(exc)
    except Exception as exc:
        tb_lines = traceback.extract_tb(sys.exc_info()[2])
        last_line = next((f.lineno for f in reversed(tb_lines) if f.filename == "<sandbox>"), None)
        if last_line:
            error_msg = f"Linha {last_line} — {type(exc).__name__}: {exc}"
        else:
            error_msg = f"{type(exc).__name__}: {exc}"
    finally:
        _AUDIT_ACTIVE["on"] = False
        signal.alarm(0)
        socket.socket = orig_socket  # type: ignore
        socket.create_connection = orig_create_conn  # type: ignore
        socket.getaddrinfo = orig_getaddrinfo  # type: ignore
        try:
            os.chdir(orig_cwd)
        except Exception:
            pass
        shutil.rmtree(tmp_dir, ignore_errors=True)

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    stdout_text = stdout_buf.getvalue()
    if len(stdout_text) > MAX_STDOUT_CHARS:
        stdout_text = stdout_text[:MAX_STDOUT_CHARS] + "\n... [saída truncada em 64 KB]"

    return {
        "ok": error_msg is None,
        "error": error_msg,
        "blocked": False,
        "securityViolations": [],
        "stdout": stdout_text,
        "tables": captured_tables,
        "charts": captured_charts,
        "metrics": captured_metrics,
        "executionMs": elapsed_ms,
        "limits": {
            "timeoutSec": bounded_timeout,
            "maxMemoryMb": MAX_DATA_MB,
            "networkDisabled": True,
            "diskWriteDisabled": True,
        },
        "versions": {
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "scipy": scipy.__version__,
        },
    }


def main() -> None:
    payload = json.loads(sys.stdin.read() or "{}")
    action = str(payload.get("action") or "execute")

    if action == "validate":
        code = str(payload.get("code") or "")
        violations = audit_code_ast(code)
        print(json.dumps({"ok": True, "valid": len(violations) == 0, "violations": violations}, ensure_ascii=False))
        return

    code = str(payload.get("code") or "")
    if not code.strip():
        print(json.dumps({"ok": False, "error": "O editor de código está vazio."}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)

    timeout_sec = int(payload.get("timeoutSec") or 8)
    csv_path = payload.get("currentCsv")
    df: Optional[pd.DataFrame] = None
    if csv_path and isinstance(csv_path, str) and os.path.exists(csv_path):
        df = pd.read_csv(csv_path, low_memory=False)

    res = run_sandbox(code, df, timeout_sec=timeout_sec)
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
