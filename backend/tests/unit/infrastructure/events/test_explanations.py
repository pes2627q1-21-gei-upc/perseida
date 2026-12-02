"""Curated explanations ca/es/en of an event (TG-55, criterion 7)."""

import json
import re
from pathlib import Path

import pytest

from app.domain.events.technical_data import Explanation
from app.domain.shared.language import Language
from app.infrastructure.events.explanations import (
    EXPLANATIONS_PATH,
    JsonExplanationCatalog,
)

KEYS = json.loads(EXPLANATIONS_PATH.read_text(encoding="utf-8")).keys()
# Any HTML tag or Markdown mark: the app shows the text as it is.
_MARKUP = re.compile(r"<[^>]*>|[*_`#\[\]]|^\s*[-+>]\s", re.MULTILINE)


@pytest.fixture
def catalog() -> JsonExplanationCatalog:
    return JsonExplanationCatalog()


def test_tg55_c7_the_catalog_has_every_category_key() -> None:
    assert {"launch", "meteor_shower", "lunar", "solar"} <= set(KEYS)


@pytest.mark.parametrize("language", list(Language))
@pytest.mark.parametrize("key", sorted(KEYS))
def test_tg55_c7_every_key_has_title_and_body_in_every_language(
    catalog: JsonExplanationCatalog, key: str, language: Language
) -> None:
    explanation = catalog.get(key, language)

    assert isinstance(explanation, Explanation)
    assert explanation.title.strip()
    assert explanation.body.strip()


@pytest.mark.parametrize("language", list(Language))
@pytest.mark.parametrize("key", sorted(KEYS))
def test_tg55_c7_texts_are_plain_without_html_or_markdown(
    catalog: JsonExplanationCatalog, key: str, language: Language
) -> None:
    explanation = catalog.get(key, language)

    assert not _MARKUP.search(explanation.title)
    assert not _MARKUP.search(explanation.body)


@pytest.mark.parametrize("key", sorted(KEYS))
def test_tg55_c7_the_three_languages_differ(
    catalog: JsonExplanationCatalog, key: str
) -> None:
    bodies = {catalog.get(key, language).body for language in Language}

    assert len(bodies) == 3


def test_tg55_c7_the_language_picks_the_text(
    catalog: JsonExplanationCatalog,
) -> None:
    assert (
        catalog.get("solar.total", Language.CA).title == "El dia es converteix en nit"
    )


def test_tg55_c7_an_unknown_subtype_falls_back_to_its_parent_key(
    catalog: JsonExplanationCatalog,
) -> None:
    assert catalog.get("solar.unheard_of", Language.EN) == catalog.get(
        "solar", Language.EN
    )
    assert catalog.get("lunar.eclipse.unheard_of", Language.EN) == catalog.get(
        "lunar", Language.EN
    )


def test_tg55_c7_a_key_without_any_parent_in_the_catalog_is_an_error(
    catalog: JsonExplanationCatalog,
) -> None:
    with pytest.raises(LookupError):
        catalog.get("comet", Language.EN)


def test_tg55_c7_a_catalog_with_a_missing_language_fails_at_load(
    tmp_path: Path,
) -> None:
    broken = tmp_path / "broken.json"
    broken.write_text(
        json.dumps({"launch": {"ca": {"title": "t", "body": "b"}}}), encoding="utf-8"
    )

    with pytest.raises(ValueError, match="launch"):
        JsonExplanationCatalog(broken)
