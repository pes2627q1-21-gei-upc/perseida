"""TG-101: default providers configured from the environment."""

import json
import sys
import threading
import types
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.classifiers import TextPrediction, get_image_classifier, get_text_classifier
from app.image_classifier import FalconsaiImageClassifier
from app.llama_server import LlamaServer
from app.main import create_app
from tests.fakes import FakeImageClassifier, wait_until_loaded

BIN = "MODERATION_LLAMA_SERVER_BIN"
MODEL = "MODERATION_TEXT_MODEL_PATH"
IMAGE = "MODERATION_IMAGE_MODEL_DIR"


class RunningServer:
    """What a started ``LlamaServer`` offers, answering "safe" to everything."""

    def __init__(self) -> None:
        texts: list[str] = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: object) -> None:
                pass

            def do_POST(self) -> None:
                request = json.loads(
                    self.rfile.read(int(self.headers["Content-Length"]))
                )
                texts.append(request["messages"][0]["content"][0]["text"])
                body = b'{"choices": [{"message": {"content": "safe"}}]}'
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        self.texts = texts
        self.starts: list[tuple[str, str]] = []
        self.stops = 0
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base_url = f"http://127.0.0.1:{self.http.server_port}"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def start(self, binary: object, model: object, **_: object) -> RunningServer:
        self.starts.append((str(binary), str(model)))
        return self

    def stop(self) -> None:
        self.stops += 1


@pytest.fixture
def llama(monkeypatch: pytest.MonkeyPatch) -> Iterator[RunningServer]:
    server = RunningServer()
    monkeypatch.setattr(LlamaServer, "start", server.start)
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    yield server
    server.http.shutdown()
    server.http.server_close()


@pytest.fixture
def text_files(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[str, str]:
    binary, model = tmp_path / "llama-server", tmp_path / "model.gguf"
    binary.write_text("")
    binary.chmod(0o755)
    model.write_text("")
    monkeypatch.setenv(BIN, str(binary))
    monkeypatch.setenv(MODEL, str(model))
    return str(binary), str(model)


def test_tg101_text_provider_starts_llama_server_from_the_environment(
    llama: RunningServer, text_files: tuple[str, str]
) -> None:
    classifier = get_text_classifier()
    try:
        assert llama.starts == [text_files]
        assert classifier.classify("Quina nit!") == TextPrediction(flagged=False)
        assert llama.texts == ["Quina nit!"]
    finally:
        classifier.close()

    assert llama.stops == 1


@pytest.mark.usefixtures("survive_load_failure")
def test_tg101_warm_up_reaches_the_model(
    llama: RunningServer, text_files: tuple[str, str]
) -> None:
    app = create_app(
        text_provider=get_text_classifier, image_provider=FakeImageClassifier
    )

    with TestClient(app) as client:
        assert wait_until_loaded(client).status_code == 200
        assert llama.texts == ["hola"]

    assert llama.stops == 1


@pytest.mark.parametrize("value", [None, "", "/nonexistent/path"])
@pytest.mark.parametrize("variable", [BIN, MODEL])
def test_tg101_text_provider_needs_existing_paths(
    llama: RunningServer,
    text_files: tuple[str, str],
    monkeypatch: pytest.MonkeyPatch,
    variable: str,
    value: str | None,
) -> None:
    if value is None:
        monkeypatch.delenv(variable)
    else:
        monkeypatch.setenv(variable, value)

    with pytest.raises(ValueError, match=variable):
        get_text_classifier()

    assert llama.starts == []


class Libraries:
    """Simulated ``torch`` and ``transformers``."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.threads: list[int] = []
        self.loads: dict[str, tuple[str, dict[str, Any]]] = {}
        self.evaluated = False
        libraries = self

        class Model:
            config = types.SimpleNamespace(id2label={0: "normal", 1: "nsfw"})

            def eval(self) -> Model:
                libraries.evaluated = True
                return self

        def loader(name: str, result: object) -> type:
            def from_pretrained(path: object, **options: Any) -> object:
                libraries.loads[name] = (str(path), options)
                return result

            return type(name, (), {"from_pretrained": staticmethod(from_pretrained)})

        torch = types.ModuleType("torch")
        torch.__dict__["set_num_threads"] = self.threads.append
        transformers = types.ModuleType("transformers")
        transformers.__dict__.update(
            AutoModelForImageClassification=loader("model", Model()),
            AutoImageProcessor=loader("processor", object()),
        )
        monkeypatch.setitem(sys.modules, "torch", torch)
        monkeypatch.setitem(sys.modules, "transformers", transformers)


def test_tg101_image_provider_loads_local_files_with_one_thread(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    libraries = Libraries(monkeypatch)
    monkeypatch.setenv(IMAGE, str(tmp_path))

    classifier = get_image_classifier()

    assert isinstance(classifier, FalconsaiImageClassifier)
    assert libraries.threads == [1]
    local = (str(tmp_path), {"local_files_only": True})
    assert libraries.loads == {"model": local, "processor": local}
    assert libraries.evaluated


@pytest.mark.parametrize("value", [None, "", "/nonexistent/path"])
def test_tg101_image_provider_needs_an_existing_directory(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    libraries = Libraries(monkeypatch)
    if value is not None:
        monkeypatch.setenv(IMAGE, value)

    with pytest.raises(ValueError, match=IMAGE):
        get_image_classifier()

    assert libraries.loads == {}
