"""Type of a solar eclipse from its USNO title (TG-55).

The titles are the real ones of the USNO year endpoint (2023, 2025-2027): a
hybrid eclipse is titled "Annular-Total".
"""

import pytest

from app.domain.events.eclipse_type import eclipse_type_from_title


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Total Solar Eclipse of 12 August 2026", "total"),
        ("Annular Solar Eclipse of 17 February 2026", "annular"),
        ("Partial Solar Eclipse of 29 March 2025", "partial"),
        ("Annular-Total Solar Eclipse of 20 April 2023", "hybrid"),
        ("Hybrid Solar Eclipse of 20 April 2023", "hybrid"),
        ("  total solar eclipse of 12 August 2026", "total"),
    ],
)
def test_tg55_the_type_comes_from_the_title(title: str, expected: str) -> None:
    assert eclipse_type_from_title(title) == expected


@pytest.mark.parametrize(
    "title", ["", "Lunar Eclipse of 7 September 2025", "Solar Eclipse of 2026 Aug. 12"]
)
def test_tg55_an_unknown_title_has_no_type(title: str) -> None:
    assert eclipse_type_from_title(title) is None
