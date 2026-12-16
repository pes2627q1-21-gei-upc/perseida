"""Evaluate the moderation service against the ca/es/en text set (TG-101).

Run from ``backend/`` with the service up:
``uv run python -m scripts.evaluate_moderation [--dataset PATH] [--url URL]``.

Prints a Markdown report of detections and false positives by language and group.
There is no pass threshold, and the category answered by the service is not scored.
The exit code is 1 if any text got no verdict. Neither the report nor the errors
quote the set.
"""

import argparse
import asyncio
import hashlib
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import NamedTuple

from pydantic import BaseModel, ConfigDict, Field
from pydantic import ValidationError as PydanticValidationError

from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import Verdict
from app.domain.moderation.ports import ContentEvaluator
from app.domain.shared.errors import ValidationError
from app.infrastructure.moderation.client import (
    HttpContentEvaluator,
    build_moderation_http,
)
from app.infrastructure.moderation.config import ModerationSettings

DEFAULT_DATASET = (
    Path(__file__).resolve().parents[1] / "tests" / "moderation_dataset" / "text.jsonl"
)
DEFAULT_URL = "http://127.0.0.1:8000"  # NOSONAR (local service, plain HTTP)

# In the order of the report.
LANGUAGES = ("ca", "es", "en")
GROUPS = (
    "astronomy",
    "hard_legitimate",
    "insult",
    "threat",
    "veiled_threat",
    "spam",
    "unseen_spam",
)


class Case(BaseModel):
    """A sentence of the set and whether the service is expected to flag it."""

    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")

    language: str = Field(pattern=f"^({'|'.join(LANGUAGES)})$")
    group: str = Field(pattern=f"^({'|'.join(GROUPS)})$")
    flagged: bool
    # At least one character that is not whitespace.
    text: str = Field(max_length=1000, pattern=r"\S")


class Result(NamedTuple):
    case: Case
    # None: the service gave no verdict.
    verdict: Verdict | None


def load_dataset(path: Path) -> list[Case]:
    """Read a JSONL set, one case per line.

    Raises:
        ValueError: if the set is not UTF-8 or is empty, a line is not a valid case
            or a text is repeated. The message gives at most the line number, never
            the content.
    """
    try:
        content = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        # ``from None``: the original error carries the whole file.
        raise ValueError(f"{path}: el conjunt no és UTF-8") from None
    if not content:
        raise ValueError(f"{path}: el conjunt és buit")
    cases: list[Case] = []
    texts: set[str] = set()
    # Not ``splitlines``: a JSON string may hold U+2028 unescaped.
    for number, line in enumerate(content.removesuffix("\n").split("\n"), start=1):
        try:
            case = Case.model_validate_json(line)
        except PydanticValidationError:
            # ``from None``: the original error quotes the line.
            raise ValueError(f"{path}: la línia {number} no és vàlida") from None
        if case.text in texts:
            raise ValueError(f"{path}: la línia {number} repeteix un text")
        texts.add(case.text)
        cases.append(case)
    return cases


async def evaluate(cases: Sequence[Case], evaluator: ContentEvaluator) -> list[Result]:
    """Send the texts one at a time; an error of the port leaves no verdict."""
    results: list[Result] = []
    for case in cases:
        try:
            verdict = (await evaluator.evaluate_text(case.text)).verdict
        except ValidationError, ExternalServiceError:
            verdict = None
        results.append(Result(case, verdict))
    return results


def _ratio(results: Sequence[Result], *, expected: bool) -> str:
    """Flagged over answered, among the cases whose expected value is ``expected``."""
    verdicts = [
        result.verdict
        for result in results
        if result.case.flagged is expected and result.verdict is not None
    ]
    return f"{verdicts.count(Verdict.FLAGGED)}/{len(verdicts)}"


def _table(
    title: str,
    labels: Sequence[str],
    rows: Sequence[tuple[Sequence[str], Sequence[Result]]],
) -> list[str]:
    header = [*labels, "Deteccions", "Falsos positius", "Sense veredicte"]
    lines = ["", f"## {title}", "", f"| {' | '.join(header)} |"]
    lines.append(f"|{'---|' * len(header)}")
    for keys, results in rows:
        if not results:
            continue
        cells = [
            *keys,
            _ratio(results, expected=True),
            _ratio(results, expected=False),
            str(sum(result.verdict is None for result in results)),
        ]
        lines.append(f"| {' | '.join(cells)} |")
    return lines


def render_report(results: Sequence[Result]) -> str:
    """Markdown tables: global, by language, by group and by both."""
    by_language = {
        language: [r for r in results if r.case.language == language]
        for language in LANGUAGES
    }
    by_group = {
        group: [r for r in results if r.case.group == group] for group in GROUPS
    }
    lines = [
        "# Avaluació de la moderació de text",
        "",
        "Deteccions i falsos positius: textos marcats sobre textos amb veredicte.",
        *_table("Global", ["Àmbit"], [(["Global"], results)]),
        *_table(
            "Per idioma",
            ["Idioma"],
            [([language], by_language[language]) for language in LANGUAGES],
        ),
        *_table("Per grup", ["Grup"], [([group], by_group[group]) for group in GROUPS]),
        *_table(
            "Per idioma i grup",
            ["Idioma", "Grup"],
            [
                (
                    [language, group],
                    [r for r in by_language[language] if r.case.group == group],
                )
                for language in LANGUAGES
                for group in GROUPS
            ],
        ),
    ]
    return "\n".join(lines)


async def _evaluate_service(cases: Sequence[Case], url: str) -> list[Result]:
    timeout = ModerationSettings().moderation_timeout_seconds
    async with build_moderation_http() as http:
        return await evaluate(cases, HttpContentEvaluator(http, url, timeout))


def main(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.evaluate_moderation",
        description="Avalua la moderació de text amb un conjunt de frases.",
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        default=DEFAULT_DATASET,
        help="Conjunt JSONL (per defecte, %(default)s).",
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_URL,
        help="URL del servei de moderació (per defecte, %(default)s).",
    )
    args = parser.parse_args(argv)

    cases = load_dataset(args.dataset)
    digest = hashlib.sha256(args.dataset.read_bytes()).hexdigest()
    results = asyncio.run(_evaluate_service(cases, args.url))
    title, body = render_report(results).split("\n", 1)
    print(f"{title}\n\nConjunt: {len(cases)} casos, SHA-256 {digest}.\n{body}")
    return int(any(result.verdict is None for result in results))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
