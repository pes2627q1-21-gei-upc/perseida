"""Curated explanations of the events, ca/es/en, versioned in the repository.

``data/event_explanations.json`` maps a key to its text in each language
(plain text: the app shows it as it is). The keys are ``launch``,
``meteor_shower``, ``lunar`` (any Moon event), ``lunar.new_moon``,
``lunar.full_moon``, ``lunar.eclipse.<total|partial|penumbral>``, ``solar`` (any
solar eclipse) and ``solar.<total|annular|partial|hybrid>``.

A key that is not in the file falls back to its parent by dropping its last
segment (``solar.unheard_of`` -> ``solar``), so a new subtype from a source
still gets the text of its category. A key with no parent at all is an error of
the code, not of the data: ``LookupError``.
"""

import json
from pathlib import Path

from pydantic import ValidationError as PydanticValidationError

from app.domain.events.technical_data import Explanation
from app.domain.shared.language import Language

EXPLANATIONS_PATH = Path(__file__).resolve().parent / "data" / "event_explanations.json"


class JsonExplanationCatalog:
    """``ExplanationCatalog`` read from the JSON file, validated at load.

    It is loaded once, when the app starts: an entry without a title or body
    in any language makes it fail at once (``ValueError``), not at a request.
    """

    def __init__(self, path: Path = EXPLANATIONS_PATH) -> None:
        raw = json.loads(path.read_text(encoding="utf-8"))
        self._texts: dict[str, dict[Language, Explanation]] = {}
        for key, languages in raw.items():
            try:
                self._texts[key] = {
                    language: Explanation.model_validate(languages[language.value])
                    for language in Language
                }
            except (KeyError, PydanticValidationError) as exc:
                raise ValueError(f"Incomplete explanation {key!r}") from exc

    def get(self, key: str, language: Language) -> Explanation:
        """Return the explanation ``key`` in ``language``, or that of the
        nearest parent key. Raises ``LookupError`` if there is none."""
        candidate = key
        while candidate:
            if candidate in self._texts:
                return self._texts[candidate][language]
            candidate = candidate.rpartition(".")[0]
        raise LookupError(f"No explanation for {key!r}")
