"""Starts a fake llama-server and then lets it die or stops it.

Run as a subprocess by ``test_llama_server.py``: the watchdog ends the process.
"""

import contextlib
import logging
import sys
import threading
import urllib.request

from app.llama_server import LlamaServer

STARTED = "SERVER_STARTED"
STOPPED = "SERVER_STOPPED_CLEANLY"
WAIT_SECONDS = 5.0


def main(action: str, binary: str, port: str) -> None:
    logging.basicConfig(format="%(levelname)s %(message)s")
    server = LlamaServer.start(binary, "model.gguf", port=int(port))
    print(STARTED, flush=True)
    if action == "die":
        # The child exits without answering.
        with contextlib.suppress(OSError):
            urllib.request.urlopen(f"{server.base_url}/die", timeout=WAIT_SECONDS)
        # The watchdog has to end the process while it waits here.
        threading.Event().wait(WAIT_SECONDS)
    else:
        server.stop()
        # Lets a watchdog that wrongly reacts to ``stop`` do so.
        for thread in threading.enumerate():
            if thread is not threading.current_thread():
                thread.join(WAIT_SECONDS)
        print(STOPPED, flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
