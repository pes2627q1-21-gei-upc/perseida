"""Veredicte de la mesura de càrrega del contenidor `moderation` (TG-101, #513; stdlib).

Esquelet de la fase vermella: encara no hi ha lògica.
"""

from dataclasses import dataclass


@dataclass
class Measurement:
    """Dades que decideixen el veredicte; `None` vol dir que no s'han pogut llegir."""

    peak_bytes: int | None
    oom_killed: bool | None
    oom_kills: int | None
    restarts: int | None
    requests: int | None
    failures: int | None


def verdict(m: Measurement) -> list[str]:
    """Codis dels motius d'incompliment; llista buida si compleix."""
    return ["not_implemented"]
