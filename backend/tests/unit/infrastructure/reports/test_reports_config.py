"""Configuració del límit de denúncies per usuària (TG-786)."""

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.infrastructure.reports.config import ReportsSettings


def test_tg786_settings_defaults() -> None:
    settings = ReportsSettings(_env_file=None)
    assert (
        settings.reports_write_rate_limit,
        settings.reports_write_rate_limit_window_seconds,
    ) == (5, 60)


@pytest.mark.parametrize(
    "field", ["reports_write_rate_limit", "reports_write_rate_limit_window_seconds"]
)
def test_tg786_settings_must_be_positive(
    field: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(field.upper(), "0")
    with pytest.raises(PydanticValidationError):
        ReportsSettings(_env_file=None)


def test_tg786_settings_are_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REPORTS_WRITE_RATE_LIMIT", "3")
    monkeypatch.setenv("REPORTS_WRITE_RATE_LIMIT_WINDOW_SECONDS", "30")
    settings = ReportsSettings(_env_file=None)
    assert (
        settings.reports_write_rate_limit,
        settings.reports_write_rate_limit_window_seconds,
    ) == (3, 30)
