"""A Python script standing in for the ``llama-server`` binary."""

import os
import socket
import sys
import time
from pathlib import Path

CHILD_OUTPUT = "CHILD_OUTPUT_QUOTING_CONTENT"
# Health checks answered 503 by the ``slow`` mode before the first 200.
SLOW_CHECKS = 3

_SCRIPT = """#!{python}
import json, os, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

mode, folder = {mode!r}, Path({folder!r})
(folder / "argv.json").write_text(json.dumps(sys.argv))
(folder / "pid").write_text(str(os.getpid()))
print({output!r}, flush=True)
print({output!r}, file=sys.stderr, flush=True)
if mode == "dies":
    sys.exit(2)
if mode == "silent":
    time.sleep(30)
    sys.exit(0)
checks = 0

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        global checks
        if self.path == "/die":
            os._exit(3)
        if self.path != "/health":
            status = 404
        else:
            checks += 1
            (folder / "checks").write_text(str(checks))
            loading = mode == "loading" or (mode == "slow" and checks <= {slow})
            status = 503 if loading else 200
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.end_headers()

port = int(sys.argv[sys.argv.index("--port") + 1])
HTTPServer(("127.0.0.1", port), Handler).serve_forever()
"""


def write_binary(folder: Path, mode: str) -> Path:
    binary = folder / "llama-server"
    binary.write_text(
        _SCRIPT.format(
            python=sys.executable,
            mode=mode,
            folder=str(folder),
            output=CHILD_OUTPUT,
            slow=SLOW_CHECKS,
        )
    )
    binary.chmod(0o755)
    return binary


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port: int = sock.getsockname()[1]
        return port


def is_alive(pid: int) -> bool:
    """Whether the process is still running; a zombie is not."""
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
    except FileNotFoundError:
        return False
    return stat.rsplit(")", 1)[1].split()[0] != "Z"


def kill_leftover(folder: Path) -> None:
    pid_file = folder / "pid"
    if pid_file.exists() and is_alive(pid := int(pid_file.read_text())):
        os.kill(pid, 9)
        deadline = time.monotonic() + 5
        while is_alive(pid) and time.monotonic() < deadline:
            time.sleep(0.01)
