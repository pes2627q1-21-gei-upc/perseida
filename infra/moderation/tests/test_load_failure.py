"""TG-101: a model that cannot load or warm up ends the process."""

import subprocess
import sys
from pathlib import Path

import pytest

from tests.failing_server import CONTENT_PREFIX, REACHED

PROJECT = Path(__file__).resolve().parents[1]
EXIT_SECONDS = 10.0


@pytest.mark.parametrize("stage", ["text_loading", "image_loading", "text_warm_up"])
def test_tg101_load_failure_ends_the_process(stage: str) -> None:
    try:
        finished = subprocess.run(
            [sys.executable, "-m", "tests.failing_server", stage],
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
