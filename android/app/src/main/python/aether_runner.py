import contextlib
import io
import json
import time
import traceback

PRELOADED_PACKAGES = ["Pillow", "fpdf2", "openpyxl", "qrcode", "sqlite3", "zipfile"]


def run_snippet(code: str) -> str:
    """Execute a local Python 3.12 snippet on-device and return structured JSON."""
    start = time.perf_counter()
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    exit_code = 0

    safe_globals = {
        "__name__": "__main__",
    }

    try:
        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            exec(compile(code, "<aether_snippet>", "exec"), safe_globals, safe_globals)
    except SystemExit as exc:
        code_val = exc.code
        exit_code = int(code_val) if isinstance(code_val, int) else 0
    except Exception:
        exit_code = 1
        traceback.print_exc(file=stderr_buf)

    duration_ms = max(1, int((time.perf_counter() - start) * 1000))
    return json.dumps(
        {
            "stdout": stdout_buf.getvalue()[:32000],
            "stderr": stderr_buf.getvalue()[:8000],
            "exitCode": exit_code,
            "durationMs": duration_ms,
            "backend": "chaquopy",
            "loadedPackages": PRELOADED_PACKAGES,
        }
    )
