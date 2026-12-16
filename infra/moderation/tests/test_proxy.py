"""TG-101: the calls to llama-server ignore the proxy variables."""

import contextlib
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from app.classifiers import get_text_classifier
from app.llama_server import LlamaServer
from tests.fake_llama import free_port, kill_leftover, write_binary


@pytest.fixture
def trap(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """A proxy set in the environment that records whatever reaches it."""
    received: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args: object) -> None:
            pass

        def _record(self) -> None:
            received.append(f"{self.command} {self.path}")
            self.send_response(502)
            self.send_header("Content-Length", "0")
            self.end_headers()

        do_GET = do_POST = do_CONNECT = _record  # noqa: N815

    proxy = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=proxy.serve_forever, daemon=True).start()
    for name in ("HTTP_PROXY", "ALL_PROXY"):
        for variable in (name, name.lower()):
            monkeypatch.setenv(variable, f"http://127.0.0.1:{proxy.server_port}")
    for variable in ("NO_PROXY", "no_proxy"):
        monkeypatch.delenv(variable, raising=False)
    yield received
    proxy.shutdown()
    proxy.server_close()


def test_tg101_health_check_does_not_use_a_proxy(
    trap: list[str], tmp_path: Path
) -> None:
    binary = str(write_binary(tmp_path, "ready"))
    try:
        server = LlamaServer.start(
            binary, "model.gguf", port=free_port(), startup_timeout=5.0
        )
        server.stop()
    finally:
        kill_leftover(tmp_path)
        # Checked even if the start failed because of the proxy.
        assert trap == []


def test_tg101_evaluation_does_not_use_a_proxy(
    trap: list[str], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Nothing listens on this port: the request fails unless it goes to the proxy.
    port = free_port()

    class Started:
        base_url = f"http://127.0.0.1:{port}"

        def stop(self) -> None:
            pass

    file = tmp_path / "file"
    file.write_text("")
    monkeypatch.setenv("MODERATION_LLAMA_SERVER_BIN", str(file))
    monkeypatch.setenv("MODERATION_TEXT_MODEL_PATH", str(file))
    monkeypatch.setattr(LlamaServer, "start", lambda *_, **__: Started())

    classifier = get_text_classifier()
    try:
        with contextlib.suppress(Exception):
            classifier.classify("hola")
    finally:
        classifier.close()

    assert trap == []
