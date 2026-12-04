"""The llama-server subprocess that serves the text model (TG-101)."""

import logging
import os
import subprocess
import threading
import time

import httpx

logger = logging.getLogger(__name__)

DEFAULT_PORT = 18081
# Not measured on the target machine.
DEFAULT_STARTUP_TIMEOUT_SECONDS = 120.0
_POLL_SECONDS = 0.1
_HEALTH_TIMEOUT_SECONDS = 5.0
_STOP_TIMEOUT_SECONDS = 5.0


class LlamaServerStartError(Exception):
    """llama-server died or was not healthy in time."""


class LlamaServer:
    def __init__(self, process: subprocess.Popen[bytes], base_url: str) -> None:
        self._process = process
        self._stopping = threading.Event()
        self.base_url = base_url

    @classmethod
    def start(
        cls,
        binary: str,
        model: str,
        *,
        port: int = DEFAULT_PORT,
        startup_timeout: float = DEFAULT_STARTUP_TIMEOUT_SECONDS,
    ) -> LlamaServer:
        """Start the child and return once its model is loaded."""
        command = [
            binary,
            *("-m", model),
            *("-t", "1", "-np", "1", "-c", "2048"),
            # No prompt cache: its default size (8192 MiB in llama.cpp at
            # revision e5cd6e3, checked with the local binary) exceeds the memory
            # limit of the service. The actual benefit has not been measured.
            *("--cache-ram", "0"),
            *("--host", "127.0.0.1", "--port", str(port), "--jinja"),
        ]
        # The output is discarded: it may quote the evaluated content.
        process = subprocess.Popen(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        server = cls(process, f"http://127.0.0.1:{port}")
        try:
            server._wait_until_healthy(startup_timeout)
        except BaseException:
            server.stop()
            raise
        threading.Thread(
            target=server._watch, name="llama-watchdog", daemon=True
        ).start()
        return server

    def _wait_until_healthy(self, timeout: float) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self._process.poll() is not None:
                raise LlamaServerStartError("llama-server exited during startup")
            if self._is_healthy():
                return
            time.sleep(_POLL_SECONDS)
        raise LlamaServerStartError("llama-server was not healthy in time")

    def _is_healthy(self) -> bool:
        try:
            response = httpx.get(
                f"{self.base_url}/health",
                timeout=_HEALTH_TIMEOUT_SECONDS,
                trust_env=False,
            )
        except httpx.TransportError:
            return False
        return response.status_code == 200

    def _watch(self) -> None:
        code = self._process.wait()
        if self._stopping.is_set():
            return
        # Without its model the service cannot evaluate: end it to be restarted.
        logger.critical("llama-server exited unexpectedly: code=%s", code)
        logging.shutdown()
        os._exit(1)

    def stop(self) -> None:
        self._stopping.set()
        self._process.terminate()
        try:
            self._process.wait(_STOP_TIMEOUT_SECONDS)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait()
