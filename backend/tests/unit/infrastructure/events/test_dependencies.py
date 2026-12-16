"""Shared event-service provider wiring (TG-75, ADR-0017)."""

from types import SimpleNamespace
from typing import cast

import pytest

from app.application.events.event_service import EventService
from app.domain.shared.ports import Cache
from app.infrastructure.events import dependencies
from tests.fakes.cache import FakeCache


def test_tg75_c1_http_provider_uses_the_shared_event_service_builder(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session_factory = object()
    sources = [object()]
    cache: Cache = FakeCache()
    service = cast(EventService, object())
    calls: list[tuple[object, object, Cache]] = []

    def build_event_service(
        received_session_factory: object,
        received_sources: object,
        received_cache: Cache,
    ) -> EventService:
        calls.append((received_session_factory, received_sources, received_cache))
        return service

    monkeypatch.setattr(
        dependencies, "build_event_service", build_event_service, raising=False
    )
    connection = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(
                session_factory=session_factory,
                event_sources=sources,
            )
        )
    )

    result = dependencies.get_event_service(connection, cache)  # type: ignore[arg-type]

    assert result is service
    assert calls == [(session_factory, sources, cache)]
