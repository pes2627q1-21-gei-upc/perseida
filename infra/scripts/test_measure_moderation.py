"""Proves del veredicte de la mesura del contenidor `moderation` (TG-101, #513; stdlib):

    python3 infra/scripts/test_measure_moderation.py

Només la lògica pura de decisió (criteris 3 i 10): el veredicte i les guardes de memòria
del host; no cal Docker ni cap contenidor.
`verdict()` torna els codis de TOTS els motius d'incompliment, cadascun un sol cop i en
qualsevol ordre; una llista buida vol dir que compleix. La latència i la memòria anònima
s'informen però no decideixen: per això no formen part de `Measurement`.

    memory           el pic de memòria (`memory.peak`) supera 2,2 GiB
    oom              `State.OOMKilled` o `oom_kill` > 0 a `memory.events`
    restarts         el contenidor s'ha reiniciat
    requests_failed  ha fallat alguna petició
    no_requests      no s'ha fet cap petició
    too_few_texts    la sèrie llarga té menys de 200 textos
    incomplete_load  les peticions no són exactament 51 més els textos de la sèrie
    missing_data     falta alguna dada (`None`)

Les 51 peticions de fora de la sèrie són 3 imatges soltes i 2 tandes de 3 ràfegues de
6 textos i 2 imatges.

`can_start()` només deixa començar amb 2,4 GiB o més de memòria disponible, i
`host_memory_critical()` la dona per crítica per sota de 150 MiB. Sense la dada, no es
comença i es considera crítica.
"""

import sys
import unittest
from dataclasses import fields, replace
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import measure_moderation  # noqa: E402
from measure_moderation import Measurement, verdict  # noqa: E402

LIMIT = int(2.2 * 1024**3)

START_MINIMUM = int(2.4 * 1024**3)
CRITICAL_BELOW = 150 * 1024**2


def passing() -> Measurement:
    """Una càrrega completa que compleix: 200 textos de sèrie i 51 + 200 peticions."""
    return Measurement(
        peak_bytes=1024**3,
        oom_killed=False,
        oom_kills=0,
        restarts=0,
        requests=251,
        failures=0,
        texts=200,
    )


class VerdictTest(unittest.TestCase):
    def assert_reasons(self, expected: list[str], **changes: Any) -> None:
        # Ordenades: l'ordre és lliure, però un codi repetit fa fallar la prova.
        self.assertEqual(
            sorted(verdict(replace(passing(), **changes))), sorted(expected)
        )

    def test_tg101_complies_when_everything_is_within_bounds(self) -> None:
        self.assert_reasons([])

    def test_tg101_fails_with_a_single_successful_request(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=1)

    def test_tg101_complies_with_a_series_longer_than_200_texts(self) -> None:
        for texts, requests in ((201, 252), (1000, 1051)):
            with self.subTest(texts=texts):
                self.assert_reasons([], texts=texts, requests=requests)

    def test_tg101_fails_with_a_series_of_199_texts(self) -> None:
        self.assert_reasons(["too_few_texts"], texts=199, requests=250)

    def test_tg101_fails_with_a_complete_load_without_series(self) -> None:
        self.assert_reasons(["too_few_texts"], texts=0, requests=51)

    def test_tg101_fails_with_one_request_less_than_expected(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=250)

    def test_tg101_fails_with_one_request_more_than_expected(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=252)

    def test_tg101_expected_requests_follow_the_length_of_the_series(self) -> None:
        # 251 peticions són una càrrega completa per a 200 textos, no per a 201.
        self.assert_reasons(["incomplete_load"], texts=201)

    def test_tg101_reports_short_series_and_incomplete_load_together(self) -> None:
        self.assert_reasons(["incomplete_load", "too_few_texts"], texts=199)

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
        self.assert_reasons(["requests_failed"], failures=passing().requests)

    def test_tg101_fails_without_any_request(self) -> None:
        self.assert_reasons(["incomplete_load", "no_requests"], requests=0)

    def test_tg101_fails_when_any_datum_is_missing(self) -> None:
        for field in fields(Measurement):
            with self.subTest(field.name):
                self.assert_reasons(["missing_data"], **{field.name: None})

    def test_tg101_reports_missing_data_once_when_everything_is_missing(self) -> None:
        everything = {f.name: None for f in fields(Measurement)}
        self.assert_reasons(["missing_data"], **everything)

    def test_tg101_reports_every_reason_at_once(self) -> None:
        self.assert_reasons(
            [
                "incomplete_load",
                "memory",
                "oom",
                "requests_failed",
                "restarts",
                "too_few_texts",
            ],
            texts=199,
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

    def test_tg101_short_series_is_reported_without_the_request_count(self) -> None:
        self.assert_reasons(["missing_data", "too_few_texts"], texts=199, requests=None)

    def test_tg101_load_is_not_compared_without_the_series_length(self) -> None:
        for requests, expected in (
            (7, ["missing_data"]),
            (0, ["missing_data", "no_requests"]),
        ):
            with self.subTest(requests=requests):
                self.assert_reasons(expected, texts=None, requests=requests)

    def test_tg101_one_oom_source_is_enough_when_the_other_is_missing(self) -> None:
        for changes in (
            {"oom_killed": True, "oom_kills": None},
            {"oom_killed": None, "oom_kills": 1},
        ):
            with self.subTest(**changes):
                self.assert_reasons(["missing_data", "oom"], **changes)

    def test_tg101_no_requests_is_reported_with_the_other_reasons(self) -> None:
        self.assert_reasons(
            ["incomplete_load", "no_requests", "restarts"], requests=0, restarts=1
        )


class CanStartTest(unittest.TestCase):
    def test_tg101_starts_with_exactly_2_4_gib_available(self) -> None:
        self.assertIs(measure_moderation.can_start(START_MINIMUM), True)

    def test_tg101_starts_with_more_than_2_4_gib_available(self) -> None:
        self.assertIs(measure_moderation.can_start(8 * 1024**3), True)

    def test_tg101_does_not_start_with_one_byte_less_than_2_4_gib(self) -> None:
        self.assertIs(measure_moderation.can_start(START_MINIMUM - 1), False)

    def test_tg101_does_not_start_without_available_memory(self) -> None:
        self.assertIs(measure_moderation.can_start(0), False)

    def test_tg101_does_not_start_when_available_memory_is_unknown(self) -> None:
        self.assertIs(measure_moderation.can_start(None), False)


class HostMemoryCriticalTest(unittest.TestCase):
    def test_tg101_exactly_150_mib_is_not_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(CRITICAL_BELOW), False)

    def test_tg101_more_than_150_mib_is_not_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(1024**3), False)

    def test_tg101_one_byte_less_than_150_mib_is_critical(self) -> None:
        critical = measure_moderation.host_memory_critical(CRITICAL_BELOW - 1)
        self.assertIs(critical, True)

    def test_tg101_no_available_memory_is_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(0), True)

    def test_tg101_unknown_available_memory_is_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(None), True)


if __name__ == "__main__":
    unittest.main()
