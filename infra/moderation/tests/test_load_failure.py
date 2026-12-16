"""TG-101: a model that cannot load or warm up ends the process."""

import subprocess
import sys
from pathlib import Path

import pytest

from tests.failing_server import CLOSED, CONTENT_PREFIX, REACHED

PROJECT = Path(__file__).resolve().parents[1]
EXIT_SECONDS = 10.0


STAGES = ["text_loading", "image_loading", "text_warm_up"]


@pytest.mark.parametrize(
    "error", ["RuntimeError", "SystemExit", "KeyboardInterrupt", "CustomBaseError"]
)
@pytest.mark.parametrize("stage", STAGES)
def test_tg101_load_failure_ends_the_process(stage: str, error: str) -> None:
    try:
        finished = subprocess.run(
            [sys.executable, "-m", "tests.failing_server", stage, error],
            cwd=PROJECT,
            capture_output=True,
            text=True,
            timeout=EXIT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        pytest.fail("the server kept running after the model failed")

    output = finished.stdout + finished.stderr
    assert REACHED in output
    assert finished.returncode != 0
    assert CONTENT_PREFIX not in output


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            [sys.executable, "-m", "tests.failing_server", *args],
            cwd=PROJECT,
            capture_output=True,
            text=True,
            timeout=EXIT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        pytest.fail("the server kept running after the model failed")


@pytest.mark.parametrize("stage", ["image_loading", "text_warm_up"])
def test_tg101_failure_after_text_loading_closes_the_text_classifier(
    stage: str,
) -> None:
    finished = _run(stage)

    assert finished.returncode == 1
    assert finished.stdout.count(CLOSED) == 1


@pytest.mark.parametrize("stage", ["image_loading", "text_warm_up"])
def test_tg101_a_failing_close_still_ends_the_process(stage: str) -> None:
    finished = _run(stage, "RuntimeError", "fails")

    output = finished.stdout + finished.stderr
    assert CLOSED in output
    assert finished.returncode == 1
    assert CONTENT_PREFIX not in output
