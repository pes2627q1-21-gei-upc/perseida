"""Proves del veredicte de la mesura del contenidor `moderation` (TG-101, #513; stdlib):

    python3 infra/scripts/test_measure_moderation.py

Només la lògica del veredicte (criteris 3 i 10): no cal Docker ni cap contenidor.
`verdict()` torna els codis de TOTS els motius d'incompliment, cadascun un sol cop i en
qualsevol ordre; una llista buida vol dir que compleix. La latència i la memòria anònima
s'informen però no decideixen: per això no formen part de `Measurement`.

    memory           el pic de memòria (`memory.peak`) supera 2,2 GiB
    oom              `State.OOMKilled` o `oom_kill` > 0 a `memory.events`
    restarts         el contenidor s'ha reiniciat
    requests_failed  ha fallat alguna petició
    no_requests      no s'ha fet cap petició
    missing_data     falta alguna dada (`None`)
"""

import sys
import unittest
from dataclasses import fields, replace
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from measure_moderation import Measurement, verdict  # noqa: E402

LIMIT = int(2.2 * 1024**3)

PASSING = Measurement(
    peak_bytes=1024**3,
    oom_killed=False,
    oom_kills=0,
    restarts=0,
    requests=100,
    failures=0,
)


class VerdictTest(unittest.TestCase):
    def assert_reasons(self, expected: list[str], **changes: Any) -> None:
        # Ordenades: l'ordre és lliure, però un codi repetit fa fallar la prova.
        self.assertEqual(sorted(verdict(replace(PASSING, **changes))), sorted(expected))

    def test_tg101_complies_when_everything_is_within_bounds(self) -> None:
        self.assert_reasons([])

    def test_tg101_complies_with_a_single_successful_request(self) -> None:
        self.assert_reasons([], requests=1)

    def test_tg101_complies_with_a_peak_of_exactly_2_2_gib(self) -> None:
        self.assert_reasons([], peak_bytes=LIMIT)

    def test_tg101_fails_with_one_byte_over_2_2_gib(self) -> None:
        self.assert_reasons(["memory"], peak_bytes=LIMIT + 1)

    def test_tg101_fails_when_docker_reports_oom_killed(self) -> None:
        self.assert_reasons(["oom"], oom_killed=True)

    def test_tg101_fails_when_the_cgroup_counts_an_oom_kill(self) -> None:
        # Un procés fill mort per OOM no marca `State.OOMKilled`.
        self.assert_reasons(["oom"], oom_kills=1)

    def test_tg101_reports_oom_once_when_both_sources_see_it(self) -> None:
        self.assert_reasons(["oom"], oom_killed=True, oom_kills=3)

    def test_tg101_fails_after_one_restart(self) -> None:
        self.assert_reasons(["restarts"], restarts=1)

    def test_tg101_fails_when_one_request_fails(self) -> None:
        self.assert_reasons(["requests_failed"], failures=1)

    def test_tg101_fails_when_every_request_fails(self) -> None:
        self.assert_reasons(["requests_failed"], failures=PASSING.requests)

    def test_tg101_fails_without_any_request(self) -> None:
        self.assert_reasons(["no_requests"], requests=0)

    def test_tg101_fails_when_any_datum_is_missing(self) -> None:
        for field in fields(Measurement):
            with self.subTest(field.name):
                self.assert_reasons(["missing_data"], **{field.name: None})

    def test_tg101_reports_missing_data_once_when_everything_is_missing(self) -> None:
        everything = {f.name: None for f in fields(Measurement)}
        self.assert_reasons(["missing_data"], **everything)

    def test_tg101_reports_every_reason_at_once(self) -> None:
        self.assert_reasons(
            ["memory", "oom", "restarts", "requests_failed"],
            peak_bytes=LIMIT + 1,
            oom_killed=True,
            oom_kills=1,
            restarts=2,
            failures=5,
        )

    def test_tg101_missing_data_does_not_hide_the_other_reasons(self) -> None:
        self.assert_reasons(
            ["missing_data", "memory", "restarts"],
            peak_bytes=LIMIT + 1,
            restarts=1,
            oom_killed=None,
        )

    def test_tg101_one_oom_source_is_enough_when_the_other_is_missing(self) -> None:
        for changes in (
            {"oom_killed": True, "oom_kills": None},
            {"oom_killed": None, "oom_kills": 1},
        ):
            with self.subTest(**changes):
                self.assert_reasons(["missing_data", "oom"], **changes)

    def test_tg101_no_requests_is_reported_with_the_other_reasons(self) -> None:
        self.assert_reasons(["no_requests", "restarts"], requests=0, restarts=1)


if __name__ == "__main__":
    unittest.main()
