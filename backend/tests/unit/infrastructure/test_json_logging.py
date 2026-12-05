import json
import logging
import sys

from app.infrastructure.api.correlation import correlation_id_var
from app.infrastructure.logging import (
    JsonFormatter,
    StripEventsQueryFilter,
    configure_logging,
)


def _record(**extra: object) -> logging.LogRecord:
    record = logging.LogRecord(
        "app.test", logging.ERROR, "f.py", 1, "hi %s", ("x",), None
    )
    for key, value in extra.items():
        setattr(record, key, value)
    return record


def test_formats_one_json_line_with_extra_fields() -> None:
    line = JsonFormatter().format(_record(job="purge"))

    payload = json.loads(line)
    assert payload["level"] == "ERROR"
    assert payload["logger"] == "app.test"
    assert payload["message"] == "hi x"
    assert payload["job"] == "purge"
    assert "timestamp" in payload


def test_includes_exception_traceback() -> None:
    try:
        raise ValueError("bad")
    except ValueError:
        record = logging.LogRecord(
            "app.test",
            logging.ERROR,
            "f.py",
            1,
            "failed",
            None,
            sys.exc_info(),
        )

    payload = json.loads(JsonFormatter().format(record))

    assert "ValueError: bad" in payload["exc_info"]


def test_configure_logging_is_idempotent() -> None:
    root = logging.getLogger()
    before = list(root.handlers)
    try:
        configure_logging()
        configure_logging()
        json_handlers = [
            h for h in root.handlers if isinstance(h.formatter, JsonFormatter)
        ]
        assert len(json_handlers) == 1
    finally:
        root.handlers = before


def test_includes_correlation_id_when_bound() -> None:
    token = correlation_id_var.set("abc-123")
    try:
        payload = json.loads(JsonFormatter().format(_record()))
    finally:
        correlation_id_var.reset(token)

    assert payload["correlation_id"] == "abc-123"


def test_omits_correlation_id_and_color_message_when_absent() -> None:
    payload = json.loads(JsonFormatter().format(_record(color_message="[1mhi")))

    assert "correlation_id" not in payload
    assert "color_message" not in payload


def test_configure_logging_routes_uvicorn_through_root() -> None:
    uvicorn_logger = logging.getLogger("uvicorn.access")
    uvicorn_logger.handlers = [logging.StreamHandler()]
    uvicorn_logger.propagate = False
    root = logging.getLogger()
    before = list(root.handlers)
    try:
        configure_logging()

        assert uvicorn_logger.handlers == []
        assert uvicorn_logger.propagate is True
    finally:
        root.handlers = before


def _access(path: str) -> logging.LogRecord:
    """A record as uvicorn's access log builds it."""
    return logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "f.py",
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", path, "1.1", 200),
        None,
    )


def test_access_log_of_events_drops_the_query_string() -> None:
    record = _access("/api/events/abc/details?lat=41.38&lon=2.17")

    assert StripEventsQueryFilter().filter(record) is True

    assert record.getMessage() == (
        '127.0.0.1:5000 - "GET /api/events/abc/details HTTP/1.1" 200'
    )


def test_access_log_of_other_paths_keeps_the_query_string() -> None:
    record = _access("/api/zones?page=2")

    assert StripEventsQueryFilter().filter(record) is True

    assert "/api/zones?page=2" in record.getMessage()


def test_access_log_of_events_without_query_is_unchanged() -> None:
    record = _access("/api/events")

    StripEventsQueryFilter().filter(record)

    assert record.getMessage() == '127.0.0.1:5000 - "GET /api/events HTTP/1.1" 200'


def test_a_record_that_is_not_an_access_line_passes_untouched() -> None:
    record = _record()

    assert StripEventsQueryFilter().filter(record) is True

    assert record.getMessage() == "hi x"


def test_configure_logging_filters_the_uvicorn_access_log_once() -> None:
    access = logging.getLogger("uvicorn.access")
    root = logging.getLogger()
    before, filters = list(root.handlers), list(access.filters)
    try:
        configure_logging()
        configure_logging()

        ours = [f for f in access.filters if isinstance(f, StripEventsQueryFilter)]
        assert len(ours) == 1
    finally:
        root.handlers = before
        access.filters = filters
