"""TG-101: the evaluated content never reaches the logs."""

import logging

import pytest

from app.classifiers import UnreadableImageError
from tests.fakes import Service

MARKER = "zzmarcador"


def test_tg101_logs_do_not_contain_the_evaluated_content(
    service: Service, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)

    # An exception that escapes the app would be logged by the server with its
    # message, so here the client re-raises it.
    with service.ready(raise_server_exceptions=True) as client:
        statuses = [client.post("/evaluate/text", json={"text": MARKER}).status_code]
        statuses.append(
            client.post("/evaluate/text", json={"text": MARKER, "x": 1}).status_code
        )
        statuses.append(
            client.post("/evaluate/image", content=MARKER.encode()).status_code
        )
        service.image.error = UnreadableImageError(MARKER)
        statuses.append(
            client.post("/evaluate/image", content=MARKER.encode()).status_code
        )
        service.image.error = RuntimeError(f"failed on {MARKER}")
        statuses.append(
            client.post("/evaluate/image", content=MARKER.encode()).status_code
        )
        service.text.error = RuntimeError(f"failed on {MARKER}")
        statuses.append(
            client.post("/evaluate/text", json={"text": MARKER}).status_code
        )

    assert statuses == [200, 422, 200, 400, 500, 500]
    assert MARKER not in caplog.text
    assert all(MARKER not in str(record.__dict__) for record in caplog.records)
