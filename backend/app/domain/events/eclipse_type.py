from app.domain.events.technical_data import SolarEclipseType

# Order matters: a hybrid eclipse is titled "Annular-Total" by USNO, so it must
# be tried before "Annular" and "Total".
_PREFIXES: tuple[tuple[str, SolarEclipseType], ...] = (
    ("annular-total", "hybrid"),
    ("hybrid", "hybrid"),
    ("total", "total"),
    ("annular", "annular"),
    ("partial", "partial"),
)


def eclipse_type_from_title(title: str) -> SolarEclipseType | None:
    """Return the type of the solar eclipse titled ``title`` by USNO (e.g.
    "Total Solar Eclipse of 12 August 2026"), or None if it is not recognised."""
    lowered = title.strip().lower()
    for prefix, eclipse_type in _PREFIXES:
        if lowered.startswith(prefix):
            return eclipse_type
    return None
