"""Loading of the bundled JPL DE421 excerpt, shared by the Skyfield adapters."""

from pathlib import Path
from typing import Any

from skyfield.api import Loader, load_file

EPHEMERIS_PATH = Path(__file__).resolve().parent / "data" / "de421_2026_2030.bsp"


def load_ephemeris(path: Path = EPHEMERIS_PATH) -> tuple[Any, Any]:
    """The ephemeris and a time scale with built-in data (no download)."""
    return load_file(str(path)), Loader(str(path.parent)).timescale(builtin=True)
