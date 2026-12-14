import contextlib
import io
import json
import os
import sys
import traceback

SDK_DIR = os.path.dirname(os.path.abspath(__file__))
if SDK_DIR not in sys.path:
    sys.path.insert(0, SDK_DIR)

from lib import create_broker_client  # noqa: E402

_REAL_STDOUT = sys.stdout
_PERSISTENT_GLOBALS = {"state": {}}


def _run_eval(req):
    req_id = req.get("id")
    code = req.get("code") or ""
    broker_sock = req.get("brokerSock")

    lib = create_broker_client(broker_sock)
    _PERSISTENT_GLOBALS["lib"] = lib

    out_buf = io.StringIO()
    err_buf = io.StringIO()
    exit_code = 0
    error_message = None

    try:
        compiled = compile(code, "<sandbox>", "exec")
        with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
            exec(compiled, _PERSISTENT_GLOBALS, _PERSISTENT_GLOBALS)
    except Exception:
        exit_code = 1
        error_message = traceback.format_exc()
        err_buf.write(error_message)
    finally:
        lib.close()
        _PERSISTENT_GLOBALS.pop("lib", None)

    resp = {
        "id": req_id,
        "ok": exit_code == 0,
        "exitCode": exit_code,
        "stdout": out_buf.getvalue(),
        "stderr": err_buf.getvalue(),
    }
    if error_message is not None:
        resp["error"] = error_message
    return resp


def main():
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as err:
            payload = {"id": None, "ok": False, "exitCode": 1, "stdout": "", "stderr": "", "error": f"Invalid worker JSON: {err}"}
            _REAL_STDOUT.write(json.dumps(payload) + "\n")
            _REAL_STDOUT.flush()
            continue
        res = _run_eval(req)
        _REAL_STDOUT.write(json.dumps(res) + "\n")
        _REAL_STDOUT.flush()


if __name__ == "__main__":
    main()
