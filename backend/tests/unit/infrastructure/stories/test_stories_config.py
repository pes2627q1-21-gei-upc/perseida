"""Settings of the 24-hour stories (TG-68, task TG-840): publication rate limit and
the media volume where their images go."""

from pathlib import Path

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.infrastructure.stories.config import StoriesSettings

BACKEND_ENV_EXAMPLE = Path(__file__).resolve().parents[4] / ".env.example"
FIELDS = ["stories_create_rate_limit", "stories_create_rate_limit_window_seconds"]


def test_tg840_stories_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    for field in [*FIELDS, "media_root"]:
        monkeypatch.delenv(field.upper(), raising=False)

    settings = StoriesSettings(_env_file=None)

    assert (
        settings.stories_create_rate_limit,
        settings.stories_create_rate_limit_window_seconds,
        settings.media_root,
    ) == (10, 60, Path("media"))


def test_tg840_stories_settings_are_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STORIES_CREATE_RATE_LIMIT", "3")
    monkeypatch.setenv("STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS", "30")
    monkeypatch.setenv("MEDIA_ROOT", "/srv/media")

    settings = StoriesSettings(_env_file=None)

    assert (
        settings.stories_create_rate_limit,
        settings.stories_create_rate_limit_window_seconds,
        settings.media_root,
    ) == (3, 30, Path("/srv/media"))


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("value", ["0", "-1"])
def test_tg840_stories_rate_limit_settings_must_be_positive(
    field: str, value: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(field.upper(), value)

    with pytest.raises(PydanticValidationError):
        StoriesSettings(_env_file=None)


def test_tg841_the_backend_env_example_documents_the_publication_rate_limit() -> None:
    lines = BACKEND_ENV_EXAMPLE.read_text(encoding="utf-8").splitlines()

    assert "STORIES_CREATE_RATE_LIMIT=10" in lines
    assert "STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS=60" in lines
