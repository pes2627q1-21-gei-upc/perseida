"""TG-101: the llama-server subprocess, with a fake binary."""

import inspect
import json
import subprocess
import sys
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.llama_server import LlamaServer, LlamaServerStartError
from tests.fake_llama import (
    CHILD_OUTPUT,
    SLOW_CHECKS,
    free_port,
    is_alive,
    kill_leftover,
    write_binary,
)
from tests.watched_server import STARTED, STOPPED

PROJECT = Path(__file__).resolve().parents[1]


@pytest.fixture
def folder(tmp_path: Path) -> Iterator[Path]:
    yield tmp_path
    kill_leftover(tmp_path)


def _pid(folder: Path) -> int:
    return int((folder / "pid").read_text())


def test_tg101_default_command_and_startup_deadline(folder: Path) -> None:
    binary = str(write_binary(folder, "dies"))

    with pytest.raises(LlamaServerStartError):
        LlamaServer.start(binary, "/models/text.gguf")

    argv = json.loads((folder / "argv.json").read_text())
    # The cache options are checked on their own, wherever they are placed.
    for option in ("--cache-ram", "--ctx-checkpoints"):
        position = argv.index(option)
        assert argv[position + 1] == "0"
        assert argv.count(option) == 1
        del argv[position : position + 2]
    # The interpreter of the shebang does not add arguments of its own.
    assert argv == [
        binary,
        *("-m", "/models/text.gguf"),
        *("-t", "1", "-np", "1", "-c", "2048"),
        *("--host", "127.0.0.1", "--port", "18081", "--jinja"),
    ]
    parameters = inspect.signature(LlamaServer.start).parameters
    assert parameters["startup_timeout"].default == 120.0


def test_tg101_start_waits_for_health_200_and_stop_ends_the_child(
    folder: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    port = free_port()

    server = LlamaServer.start(
        str(write_binary(folder, "slow")), "model.gguf", port=port
    )
    try:
        assert int((folder / "checks").read_text()) == SLOW_CHECKS + 1
        assert server.base_url == f"http://127.0.0.1:{port}"
        with urllib.request.urlopen(f"{server.base_url}/health", timeout=5) as ok:
            assert ok.status == 200
        assert is_alive(_pid(folder))
    finally:
        server.stop()

    assert not is_alive(_pid(folder))
    captured = capfd.readouterr()
    assert CHILD_OUTPUT not in captured.out + captured.err


def test_tg101_child_dying_during_startup_fails_without_waiting(folder: Path) -> None:
    binary = str(write_binary(folder, "dies"))

    # The test would take the whole deadline if the death were not noticed.
    with pytest.raises(LlamaServerStartError):
        LlamaServer.start(binary, "model.gguf", port=free_port(), startup_timeout=600)


@pytest.mark.parametrize("mode", ["loading", "silent"])
def test_tg101_startup_deadline_fails_and_leaves_no_child(
    folder: Path, mode: str
) -> None:
    binary = str(write_binary(folder, mode))

    with pytest.raises(LlamaServerStartError):
        LlamaServer.start(binary, "model.gguf", port=free_port(), startup_timeout=1.0)

    assert not is_alive(_pid(folder))


def _watched(folder: Path, action: str) -> subprocess.CompletedProcess[str]:
    binary = str(write_binary(folder, "ready"))
    return subprocess.run(
        [
            sys.executable,
            *("-m", "tests.watched_server", action, binary, str(free_port())),
        ],
        cwd=PROJECT,
        capture_output=True,
        text=True,
        timeout=20,
    )


def test_tg101_child_dying_later_ends_the_service(folder: Path) -> None:
    finished = _watched(folder, "die")

    output = finished.stdout + finished.stderr
    assert STARTED in output
    assert finished.returncode == 1
    assert "CRITICAL" in finished.stderr
    assert "Traceback" not in output
    assert CHILD_OUTPUT not in output


def test_tg101_stop_does_not_trigger_the_watchdog(folder: Path) -> None:
    finished = _watched(folder, "stop")

    assert finished.returncode == 0
    assert STOPPED in finished.stdout
    assert "CRITICAL" not in finished.stderr
    assert not is_alive(_pid(folder))
