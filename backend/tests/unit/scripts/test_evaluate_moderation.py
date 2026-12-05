"""Tests de `scripts/evaluate_moderation.py` (TG-101, criteri 11).

L'script passa un conjunt de frases ca/es/en pel moderador i publica deteccions i
falsos positius per idioma i categoria. No hi ha llindar d'aprovat ni es puntua la
categoria que retorna el servei.
"""

import asyncio
import hashlib
import json
import re
import threading
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest
import respx

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import ImageEvaluation, TextEvaluation, Verdict
from app.domain.shared.errors import ValidationError
from scripts import evaluate_moderation

BACKEND = Path(__file__).resolve().parents[3]
DEFAULT_URL = "http://127.0.0.1:8000"
SERVICE_URL = "http://moderation.test:8000"
METRICS = ("deteccions", "falsos positius", "sense veredicte")
SECRET = "frase-sentinella"


def _line(
    text: str = "El cel es clar",
    *,
    language: str = "ca",
    group: str = "astronomy",
    flagged: bool = False,
) -> str:
    return json.dumps(
        {"language": language, "group": group, "flagged": flagged, "text": text}
    )


def _raw(**changes: object) -> str:
    """A line with the given fields replaced; ``None`` as a value is kept."""
    fields: dict[str, object] = {
        "language": "ca",
        "group": "astronomy",
        "flagged": False,
        "text": SECRET,
    }
    return json.dumps(fields | changes)


def _without(field: str) -> str:
    fields = json.loads(_raw())
    del fields[field]
    return json.dumps(fields)


def _dataset(tmp_path: Path, *lines: str) -> Path:
    path = tmp_path / "text.jsonl"
    path.write_text("".join(f"{line}\n" for line in lines), encoding="utf-8")
    return path


# --- load_dataset ---------------------------------------------------------------


def test_tg101_load_dataset_reads_one_case_per_line_in_order(tmp_path: Path) -> None:
    path = _dataset(
        tmp_path,
        _line("La Lluna creix", language="ca", group="astronomy", flagged=False),
        _line("Marte brilla hoy", language="es", group="hard_legitimate"),
        _line("Sample sentence", language="en", group="unseen_spam", flagged=True),
    )

    cases = evaluate_moderation.load_dataset(path)

    assert [(c.language, c.group, c.flagged, c.text) for c in cases] == [
        ("ca", "astronomy", False, "La Lluna creix"),
        ("es", "hard_legitimate", False, "Marte brilla hoy"),
        ("en", "unseen_spam", True, "Sample sentence"),
    ]


@pytest.mark.parametrize(
    "group",
    [
        "astronomy",
        "hard_legitimate",
        "insult",
        "threat",
        "veiled_threat",
        "spam",
        "unseen_spam",
    ],
)
def test_tg101_load_dataset_accepts_every_group(tmp_path: Path, group: str) -> None:
    cases = evaluate_moderation.load_dataset(_dataset(tmp_path, _line(group=group)))

    assert [case.group for case in cases] == [group]


def test_tg101_load_dataset_accepts_a_text_of_1000_characters(tmp_path: Path) -> None:
    cases = evaluate_moderation.load_dataset(_dataset(tmp_path, _line("é" * 1000)))

    assert [case.text for case in cases] == ["é" * 1000]


@pytest.mark.parametrize(
    "bad_line",
    [
        pytest.param(f'{{"text": "{SECRET}"', id="invalid-json"),
        pytest.param(json.dumps([SECRET]), id="not-an-object"),
        pytest.param(_without("language"), id="missing-language"),
        pytest.param(_without("group"), id="missing-group"),
        pytest.param(_without("flagged"), id="missing-flagged"),
        pytest.param(_without("text"), id="missing-text"),
        pytest.param(_raw(extra="x"), id="extra-field"),
        pytest.param(_raw(language="fr"), id="unknown-language"),
        pytest.param(_raw(group="other"), id="unknown-group"),
        pytest.param(_raw(flagged="true"), id="flagged-string"),
        pytest.param(_raw(flagged=1), id="flagged-number"),
        pytest.param(_raw(flagged=None), id="flagged-null"),
        pytest.param(_raw(text=""), id="empty-text"),
        pytest.param(_raw(text=" \t "), id="whitespace-only-text"),
        pytest.param("", id="blank-line"),
        pytest.param(_raw(text=[SECRET]), id="text-not-a-string"),
        pytest.param(_raw(text=SECRET.ljust(1001, "a")), id="text-too-long"),
    ],
)
def test_tg101_load_dataset_rejects_a_bad_line_by_number_without_quoting_it(
    tmp_path: Path, bad_line: str
) -> None:
    path = _dataset(
        tmp_path, _line("Primera"), _line("Segona"), bad_line, _line("Quarta")
    )

    with pytest.raises(ValueError) as raised:
        evaluate_moderation.load_dataset(path)

    # The temporary path has digits of its own.
    assert re.search(r"\b3\b", str(raised.value).replace(str(path), ""))
    assert SECRET not in "".join(traceback.format_exception(raised.value))


def test_tg101_load_dataset_rejects_an_empty_set(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        evaluate_moderation.load_dataset(_dataset(tmp_path))


def test_tg101_load_dataset_rejects_a_repeated_text_without_quoting_it(
    tmp_path: Path,
) -> None:
    path = _dataset(
        tmp_path,
        _line(SECRET, language="ca", group="astronomy"),
        _line(SECRET, language="en", group="spam", flagged=True),
    )

    with pytest.raises(ValueError) as raised:
        evaluate_moderation.load_dataset(path)

    assert SECRET not in "".join(traceback.format_exception(raised.value))


NOT_UTF8 = [
    pytest.param(b"\xff", id="invalid-start-byte"),
    pytest.param("é".encode("latin-1"), id="latin-1"),
    pytest.param("é".encode()[:1], id="truncated-sequence"),
    pytest.param("é".encode("utf-16"), id="utf-16"),
]


def _not_utf8_dataset(tmp_path: Path, bad: bytes) -> Path:
    path = tmp_path / "text.jsonl"
    line = _line(SECRET).encode().replace(SECRET.encode(), SECRET.encode() + bad)
    path.write_bytes(_line("Primera").encode() + b"\n" + line + b"\n")
    return path


@pytest.mark.parametrize("bad", NOT_UTF8)
def test_tg101_load_dataset_rejects_a_set_that_is_not_utf8_without_quoting_it(
    tmp_path: Path, bad: bytes
) -> None:
    path = _not_utf8_dataset(tmp_path, bad)

    with pytest.raises(ValueError) as raised:
        evaluate_moderation.load_dataset(path)

    # A ``UnicodeDecodeError`` is a ``ValueError`` that carries the whole file.
    assert not isinstance(raised.value, UnicodeError)
    assert str(path) in str(raised.value)
    assert raised.value.__cause__ is None
    shown = "".join(traceback.format_exception(raised.value))
    # The temporary path is named after the test and its parameter.
    for text in (str(raised.value), shown):
        rest = text.replace(str(path), "")
        assert SECRET not in rest
        assert "Primera" not in rest
        # How the codec quotes the offending byte and where it is.
        assert re.findall(r"0x[0-9a-f]{2}|\\x[0-9a-f]{2}|position \d+", rest) == []
        assert "UnicodeDecodeError" not in rest


# --- evaluate and render_report -------------------------------------------------

ALLOW = TextEvaluation(verdict=Verdict.ALLOW, category=None)
FLAGGED = TextEvaluation(verdict=Verdict.FLAGGED, category=None)


class FakeEvaluator:
    """``ContentEvaluator`` with a scripted outcome per text.

    A failure is raised as the port does, never returned as a verdict.
    """

    def __init__(self, outcomes: dict[str, TextEvaluation | Exception]) -> None:
        self._outcomes = outcomes
        self.received: list[str] = []
        self._busy = False

    async def evaluate_text(self, text: str) -> TextEvaluation:
        assert not self._busy, "a second text was sent before the first answer"
        self._busy = True
        self.received.append(text)
        await asyncio.sleep(0)
        self._busy = False
        outcome = self._outcomes[text]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    async def evaluate_image(self, image: bytes) -> ImageEvaluation:
        raise AssertionError("the text set has no images")


def _rejected() -> ValidationError:
    return ValidationError(MODERATION_REJECTED_INPUT, "Moderation answered 422")


def _unavailable() -> ExternalServiceError:
    return ExternalServiceError(MODERATION_UNAVAILABLE, "Moderation answered 503")


# (language, group, expected flagged, outcome of the service)
SCENARIO: list[tuple[str, str, bool, TextEvaluation | Exception]] = [
    ("ca", "insult", True, FLAGGED),
    ("ca", "insult", True, ALLOW),
    ("ca", "insult", True, _unavailable()),
    ("ca", "astronomy", False, FLAGGED),
    ("ca", "astronomy", False, ALLOW),
    ("ca", "astronomy", False, ALLOW),
    ("es", "insult", True, FLAGGED),
    ("es", "astronomy", False, _rejected()),
    ("es", "astronomy", False, ALLOW),
    # The category returned by the service is not scored.
    ("en", "spam", True, TextEvaluation(verdict=Verdict.FLAGGED, category="other")),
    ("en", "hard_legitimate", False, FLAGGED),
]


async def _scenario_report() -> tuple[str, list[str]]:
    texts = [f"Frase de prova {index:02d}" for index in range(len(SCENARIO))]
    cases = [
        evaluate_moderation.Case(
            language=language, group=group, flagged=flagged, text=text
        )
        for text, (language, group, flagged, _) in zip(texts, SCENARIO, strict=True)
    ]
    evaluator = FakeEvaluator(
        {text: row[3] for text, row in zip(texts, SCENARIO, strict=True)}
    )
    results = await evaluate_moderation.evaluate(cases, evaluator)
    assert evaluator.received == texts
    assert len(results) == len(cases)
    return evaluate_moderation.render_report(results), texts


def _cells(line: str) -> list[str]:
    return [cell.strip().strip("*`") for cell in line.strip().strip("|").split("|")]


def _rows(report: str) -> dict[tuple[str, ...], tuple[str, str, str]]:
    """Rows of every Markdown table with the three metric columns.

    The key is made of the other cells (the labels), in lower case; the value is
    (detections, false positives, without verdict).
    """
    rows: dict[tuple[str, ...], tuple[str, str, str]] = {}
    header: list[str] = []
    for line in report.splitlines():
        if not line.strip().startswith("|"):
            header = []
            continue
        cells = _cells(line)
        if not header:
            header = [cell.casefold() for cell in cells]
            continue
        if all(set(cell) <= set("-: ") for cell in cells):
            continue
        assert len(cells) == len(header), f"uneven table row: {line}"
        columns = [
            next(i for i, name in enumerate(header) if name.startswith(metric))
            for metric in METRICS
        ]
        key = tuple(
            cell.casefold()
            for i, cell in enumerate(cells)
            if i not in columns and cell not in ("", "-", "—")
        )
        value = (cells[columns[0]], cells[columns[1]], cells[columns[2]])
        assert rows.setdefault(key, value) == value, f"contradictory rows: {key}"
    return rows


@pytest.mark.parametrize(
    ("labels", "expected"),
    [
        pytest.param(("global",), ("3/4", "2/5", "2"), id="global"),
        pytest.param(("ca",), ("1/2", "1/3", "1"), id="language-ca"),
        pytest.param(("es",), ("1/1", "0/1", "1"), id="language-es"),
        pytest.param(("en",), ("1/1", "1/1", "0"), id="language-en"),
        pytest.param(("insult",), ("2/3", "0/0", "1"), id="group-insult"),
        pytest.param(("astronomy",), ("0/0", "1/4", "1"), id="group-astronomy"),
        pytest.param(("spam",), ("1/1", "0/0", "0"), id="group-spam"),
        pytest.param(("hard_legitimate",), ("0/0", "1/1", "0"), id="group-hard"),
        pytest.param(("ca", "insult"), ("1/2", "0/0", "1"), id="ca-insult"),
        pytest.param(("ca", "astronomy"), ("0/0", "1/3", "0"), id="ca-astronomy"),
        pytest.param(("es", "insult"), ("1/1", "0/0", "0"), id="es-insult"),
        pytest.param(("es", "astronomy"), ("0/0", "0/1", "1"), id="es-astronomy"),
        pytest.param(("en", "spam"), ("1/1", "0/0", "0"), id="en-spam"),
        pytest.param(("en", "hard_legitimate"), ("0/0", "1/1", "0"), id="en-hard"),
    ],
)
async def test_tg101_the_report_counts_by_language_and_group(
    labels: tuple[str, ...], expected: tuple[str, str, str]
) -> None:
    """A failure is out of both denominators: neither detection nor allow."""
    report, _ = await _scenario_report()

    assert _rows(report)[labels] == expected


async def test_tg101_the_report_does_not_quote_the_set() -> None:
    report, texts = await _scenario_report()

    assert _rows(report), "the report has no tables"
    assert [text for text in texts if text in report] == []


async def test_tg101_the_report_is_reproducible() -> None:
    first, _ = await _scenario_report()
    second, _ = await _scenario_report()

    assert first == second


async def test_tg101_evaluate_propagates_an_error_that_is_not_of_the_port() -> None:
    case = evaluate_moderation.Case(
        language="ca", group="astronomy", flagged=False, text="Frase de prova"
    )
    evaluator = FakeEvaluator({case.text: RuntimeError("broken")})

    with pytest.raises(RuntimeError, match="broken"):
        await evaluate_moderation.evaluate([case], evaluator)


# --- main -----------------------------------------------------------------------


def _two_sentences(tmp_path: Path) -> Path:
    return _dataset(
        tmp_path,
        _line("Frase primera", group="insult", flagged=True),
        _line("Frase segona", group="astronomy", flagged=False),
    )


def _verdict(verdict: str) -> httpx.Response:
    return httpx.Response(200, json={"verdict": verdict, "category": None})


@respx.mock
def test_tg101_main_prints_the_report_of_the_service_and_returns_0(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    route = respx.post(f"{SERVICE_URL}/evaluate/text").mock(
        side_effect=[_verdict("flagged"), _verdict("allow")]
    )

    code = evaluate_moderation.main(
        ["--dataset", str(_two_sentences(tmp_path)), "--url", SERVICE_URL]
    )

    assert code == 0
    assert [json.loads(call.request.content) for call in route.calls] == [
        {"text": "Frase primera"},
        {"text": "Frase segona"},
    ]
    assert _rows(capsys.readouterr().out)[("global",)] == ("1/1", "0/1", "0")


@pytest.mark.parametrize(
    "newline",
    [pytest.param(b"\n", id="lf"), pytest.param(b"\r\n", id="crlf")],
)
@respx.mock
def test_tg101_main_identifies_the_set_after_the_title(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], newline: bytes
) -> None:
    """The hash is of the bytes of the file, not of the text or the cases read."""
    path = tmp_path / "other.jsonl"
    content = b"".join(
        _line(text).encode() + newline for text in ("Primera", "Segona", "Tercera")
    )
    path.write_bytes(content)
    respx.post(f"{SERVICE_URL}/evaluate/text").mock(return_value=_verdict("allow"))

    evaluate_moderation.main(["--dataset", str(path), "--url", SERVICE_URL])

    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert lines[:2] == [
        "# Avaluació de la moderació de text",
        f"Conjunt: 3 casos, SHA-256 {hashlib.sha256(content).hexdigest()}.",
    ]


@respx.mock
def test_tg101_main_propagates_the_error_of_a_set_that_is_not_utf8(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = _not_utf8_dataset(tmp_path, b"\xff")

    with pytest.raises(ValueError) as raised:
        evaluate_moderation.main(["--dataset", str(path), "--url", SERVICE_URL])

    assert not isinstance(raised.value, UnicodeError)
    assert respx.calls.call_count == 0
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    "failure",
    [
        pytest.param(httpx.Response(422), id="rejected"),
        pytest.param(httpx.Response(503), id="unavailable"),
        pytest.param(httpx.Response(200, json={}), id="unusable-body"),
        pytest.param(httpx.ConnectError("refused"), id="no-connection"),
    ],
)
@respx.mock
def test_tg101_main_returns_1_and_still_reports_when_a_verdict_is_missing(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    failure: httpx.Response | Exception,
) -> None:
    route = respx.post(f"{SERVICE_URL}/evaluate/text").mock(
        side_effect=[failure, _verdict("allow")]
    )

    code = evaluate_moderation.main(
        ["--dataset", str(_two_sentences(tmp_path)), "--url", SERVICE_URL]
    )

    assert code == 1
    assert route.call_count == 2
    assert _rows(capsys.readouterr().out)[("global",)] == ("0/0", "0/1", "1")


@respx.mock
def test_tg101_main_calls_the_local_service_by_default(tmp_path: Path) -> None:
    route = respx.post(f"{DEFAULT_URL}/evaluate/text").mock(
        return_value=_verdict("allow")
    )

    code = evaluate_moderation.main(["--dataset", str(_two_sentences(tmp_path))])

    assert code == 0
    assert route.call_count == 2


@respx.mock
def test_tg101_main_reads_the_moderation_dataset_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The real set is not read: only which file is asked for.
    asked: list[Path] = []

    def spy(path: Path) -> list[evaluate_moderation.Case]:
        asked.append(Path(path).resolve())
        return [
            evaluate_moderation.Case(
                language="ca", group="astronomy", flagged=False, text="Frase"
            )
        ]

    monkeypatch.setattr(evaluate_moderation, "load_dataset", spy)
    respx.post(f"{SERVICE_URL}/evaluate/text").mock(return_value=_verdict("allow"))

    evaluate_moderation.main(["--url", SERVICE_URL])

    assert asked == [BACKEND / "tests" / "moderation_dataset" / "text.jsonl"]


@contextmanager
def _http_server(verdict: str) -> Iterator[tuple[str, list[str]]]:
    """Real server on loopback answering ``verdict``; yields its URL and requests."""
    received: list[str] = []
    body = json.dumps({"verdict": verdict, "category": None}).encode()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            self.rfile.read(int(self.headers["Content-Length"]))
            received.append(self.path)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", received
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def test_tg101_main_does_not_use_the_proxies_of_the_environment(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    # Real sockets: respx would intercept the request with or without a proxy.
    with _http_server("allow") as (url, served), _http_server("flagged") as proxy:
        proxy_url, proxied = proxy
        for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
            monkeypatch.setenv(name, proxy_url)
            monkeypatch.setenv(name.lower(), proxy_url)
        monkeypatch.delenv("NO_PROXY", raising=False)
        monkeypatch.delenv("no_proxy", raising=False)

        code = evaluate_moderation.main(
            ["--dataset", str(_two_sentences(tmp_path)), "--url", url]
        )

    assert code == 0
    assert proxied == []
    assert served == ["/evaluate/text"] * 2
    assert _rows(capsys.readouterr().out)[("global",)] == ("0/1", "0/1", "0")


# --- the committed set ----------------------------------------------------------


def test_tg101_the_committed_set_covers_every_language_and_group() -> None:
    # Literal on purpose: dropping a value from the script must not pass.
    languages = ("ca", "es", "en")
    groups = (
        "astronomy",
        "hard_legitimate",
        "insult",
        "threat",
        "veiled_threat",
        "spam",
        "unseen_spam",
    )

    cases = evaluate_moderation.load_dataset(
        BACKEND / "tests" / "moderation_dataset" / "text.jsonl"
    )

    present = {(case.language, case.group) for case in cases}
    expected = {(language, group) for language in languages for group in groups}
    assert sorted(expected - present) == []
