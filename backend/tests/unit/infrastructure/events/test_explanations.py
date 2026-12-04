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


@pytest.mark.parametrize("language", list(Language))
@pytest.mark.parametrize("key", sorted(KEYS))
def test_tg55_c7_a_period_is_never_introduced_by_the_ungrammatical_cada_uns(
    catalog: JsonExplanationCatalog, key: str, language: Language
) -> None:
    body = catalog.get(key, language).body

    assert "cada uns" not in body
    assert "cada unos" not in body


@pytest.mark.parametrize(
    ("language", "wrong"),
    [
        (Language.CA, "triga uns 29,5 dies a donar la volta"),
        (Language.ES, "tarda unos 29,5 días en dar la vuelta"),
        (Language.EN, "takes about 29.5 days to go around"),
    ],
)
def test_tg55_c7_the_29_5_days_are_the_cycle_of_phases_not_the_orbit(
    catalog: JsonExplanationCatalog, language: Language, wrong: str
) -> None:
    body = catalog.get("lunar", language).body

    assert wrong not in body
    assert {
        Language.CA: "aproximadament cada 29,5 dies",
        Language.ES: "aproximadamente cada 29,5 días",
        Language.EN: "about every 29.5 days",
    }[language] in body


@pytest.mark.parametrize(
    ("language", "claim"),
    [
        (Language.CA, "prop d'una hora i mitja"),
        (Language.ES, "cerca de una hora y media"),
        (Language.EN, "close to an hour and a half"),
    ],
)
def test_tg55_c7_a_lunar_totality_lasts_up_to_almost_two_hours(
    catalog: JsonExplanationCatalog, language: Language, claim: str
) -> None:
    body = catalog.get("lunar.eclipse.total", language).body

    assert claim not in body
    assert {
        Language.CA: "fins a gairebé dues hores",
        Language.ES: "hasta casi dos horas",
        Language.EN: "up to almost two hours",
    }[language] in body


@pytest.mark.parametrize(
    ("language", "claims"),
    [
        (
            Language.CA,
            (
                "ulleres d'eclipsi homologades",
                "fases parcials abans i després",
                "franja de totalitat",
                "tapa completament la cara brillant del sol",
            ),
        ),
        (
            Language.ES,
            (
                "gafas de eclipse homologadas",
                "fases parciales anteriores y posteriores",
                "franja de totalidad",
                "tapa por completo la cara brillante del sol",
            ),
        ),
        (
            Language.EN,
            (
                "certified eclipse glasses",
                "partial phases before and after totality",
                "path of totality",
                "moon completely covers the sun's bright face",
            ),
        ),
    ],
)
def test_tg55_c7_total_solar_eclipse_copy_has_phase_specific_eye_safety(
    catalog: JsonExplanationCatalog,
    language: Language,
    claims: tuple[str, ...],
) -> None:
    body = catalog.get("solar.total", language).body.lower()

    assert all(claim in body for claim in claims)


@pytest.mark.parametrize(
    ("language", "annular", "total", "safety_claims", "unsafe_claim"),
    [
        (
            Language.CA,
            "anul·lar en alguns punts",
            "total en d'altres",
            ("fases parcials i anulars", "només", "dins la franja", "completament"),
            "durant tot l'eclipsi",
        ),
        (
            Language.ES,
            "anular en algunos puntos",
            "total en otros",
            (
                "fases parciales y anulares",
                "solo",
                "dentro de la franja",
                "completamente",
            ),
            "durante todo el eclipse",
        ),
        (
            Language.EN,
            "annular at some points",
            "total at others",
            (
                "partial and annular phases",
                "only",
                "inside the path",
                "completely",
            ),
            "throughout the entire eclipse",
        ),
    ],
)
def test_tg55_c7_hybrid_solar_eclipse_copy_names_annular_and_total_phases(
    catalog: JsonExplanationCatalog,
    language: Language,
    annular: str,
    total: str,
    safety_claims: tuple[str, ...],
    unsafe_claim: str,
) -> None:
    body = catalog.get("solar.hybrid", language).body.lower()

    assert annular in body
    assert total in body
    assert all(claim in body for claim in safety_claims)
    assert unsafe_claim not in body
