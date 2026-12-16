"""HTTP provider of the story service (TG-68, task TG-841): the same wiring as the
scheduler purge (``build_story_service``) over the lifespan resources."""

from types import SimpleNamespace
from typing import Any, cast, get_args, get_type_hints
from unittest.mock import MagicMock

import pytest
from fastapi.params import Depends
from starlette.requests import HTTPConnection

from app.infrastructure.stories import dependencies
from app.infrastructure.stories.config import StoriesSettings
from app.infrastructure.stories.dependencies import (
    StoryServiceDep,
    get_stories_settings,
    get_story_service,
)


def test_tg841_the_provider_builds_the_service_over_the_lifespan_resources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[Any, ...]] = []
    built = object()

    def fake_build(*args: Any) -> object:
        calls.append(args)
        return built

    monkeypatch.setattr(dependencies, "build_story_service", fake_build)
    factory, redis = MagicMock(), MagicMock()
    state = SimpleNamespace(session_factory=factory, redis=redis)
    conn = cast(HTTPConnection, SimpleNamespace(app=SimpleNamespace(state=state)))
    settings = StoriesSettings(_env_file=None)

    service = get_story_service(conn, settings)

    assert service is built
    assert calls == [(factory, redis, settings)]


def test_tg841_the_dependency_resolves_the_provider() -> None:
    [marker] = [m for m in get_args(StoryServiceDep) if isinstance(m, Depends)]

    assert marker.dependency is get_story_service


def test_tg841_the_settings_of_the_provider_come_from_the_cached_reader() -> None:
    annotation = get_type_hints(get_story_service, include_extras=True)["settings"]
    [marker] = [m for m in get_args(annotation) if isinstance(m, Depends)]

    assert marker.dependency is get_stories_settings
