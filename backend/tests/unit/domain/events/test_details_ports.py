"""Ports of the event details (TG-55, criteria 4, 6 and 7)."""

import inspect

from app.domain.events import ports


def test_tg55_c4_the_lunar_calculator_computes_at_an_instant() -> None:
    assert list(inspect.signature(ports.LunarCalculator.compute).parameters) == [
        "self",
        "at",
    ]


def test_tg55_c6_the_local_circumstances_port_takes_date_and_place() -> None:
    method = ports.SolarEclipseLocalCircumstances.get

    assert inspect.iscoroutinefunction(method)
    assert list(inspect.signature(method).parameters) == [
        "self",
        "event_date",
        "latitude",
        "longitude",
    ]


def test_tg55_c7_the_explanation_catalog_gets_by_key_and_language() -> None:
    assert list(inspect.signature(ports.ExplanationCatalog.get).parameters) == [
        "self",
        "key",
        "language",
    ]
