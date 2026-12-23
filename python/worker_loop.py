import io
import json
import sys
from typing import Callable, Dict, Any, List


def run_worker(
    build_argv: Callable[[Dict[str, Any]], List[str]],
    main_fn: Callable[[], None],
) -> None:
    real_stdin = sys.stdin
    real_stdout = sys.stdout
    real_stderr = sys.stderr
    base_argv = [sys.argv[0]]

    for raw in real_stdin:
        line = raw.strip()
        if not line:
            continue
        out_buf = io.StringIO()
        err_buf = io.StringIO()
        code = 0
        payload: Dict[str, Any] = {}
        try:
            payload = json.loads(line)
            if not isinstance(payload, dict):
                raise ValueError("Payload deve ser um objeto JSON.")
        except Exception as exc:
            response = {"ok": False, "error": f"Payload inválido no worker Python: {exc}"}
            real_stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            real_stdout.flush()
            continue

        try:
            sys.stdin = io.StringIO(json.dumps(payload, ensure_ascii=False))
            sys.stdout = out_buf
            sys.stderr = err_buf
            sys.argv = build_argv(payload) or base_argv
            try:
                main_fn()
            except SystemExit as exc:
                code = exc.code if isinstance(exc.code, int) else 1
            except Exception as exc:
                code = 1
                err_buf.write(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        finally:
            sys.stdin = real_stdin
            sys.stdout = real_stdout
            sys.stderr = real_stderr

        out_text = out_buf.getvalue().strip()
        err_text = err_buf.getvalue().strip()
        response_text: str
        if code == 0 and out_text:
            try:
                response_text = json.dumps(
                    json.loads(out_text), ensure_ascii=False, separators=(",", ":")
                )
            except Exception:
                response_text = json.dumps(
                    {"ok": False, "error": "Resposta inválida do worker Python."},
                    ensure_ascii=False,
                )
        else:
            parsed_err = None
            if err_text:
                try:
                    candidate = json.loads(err_text)
                    if isinstance(candidate, dict):
                        parsed_err = candidate
                except Exception:
                    parsed_err = None
            if not parsed_err:
                parsed_err = {
                    "ok": False,
                    "error": (err_text[:500] if err_text else "Erro no worker Python."),
                }
            response_text = json.dumps(parsed_err, ensure_ascii=False)

        real_stdout.write(response_text.replace("\n", " ") + "\n")
        real_stdout.flush()
