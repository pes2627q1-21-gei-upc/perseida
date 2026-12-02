"""Leaving an outing drops its chat room from the open sockets (TG-668, PR 4).

Contract: ``OutingService`` gets a ``pubsub`` (keyword) and
``leave(user_id, outing_id, *, google_sub)``. After removing the participant it
publishes on ``room_revocation_channel(google_sub)`` the payload
``{"room": "chat:outing:<id>"}``, as ``SubscriptionService.unsubscribe`` does for
an event; if the bus is down the leave stands and a warning is logged.
"""

import json
import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.outings.outing_service import OutingService
from app.application.shared.errors import ExternalServiceError
from app.domain.outings.errors import OUTING_AUTHOR_CANNOT_LEAVE
from app.domain.outings.models import OutingAuthor
from app.domain.realtime.models import chat_outing_room, room_revocation_channel
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.shared.location import Location
from tests.fakes.events import FakeEventRepository
from tests.fakes.outings import FakeOutingParticipants, FakeOutingRepository
from tests.fakes.pubsub import FakePubSub

NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)
ANNA = OutingAuthor(id=uuid.uuid7(), display_name="Anna", avatar_url=None)
BIEL = OutingAuthor(id=uuid.uuid7(), display_name="Biel", avatar_url=None)
BIEL_SUB = "google-biel"
MONTSEC = Location(latitude=42.0517, longitude=0.7296)


class _OrderedPubSub(FakePubSub):
    """Remembers whether the user was still a participant when it published."""

    def __init__(self, participants: FakeOutingParticipants) -> None:
        super().__init__()
        self._participants = participants
        self.still_participating: list[bool] = []

    async def publish(self, channel: str, message: str) -> None:
        self.still_participating.append(
            any(user == BIEL.id for user, _ in self._participants.joined)
        )
        await super().publish(channel, message)


def _service(
    pubsub: FakePubSub | None = None,
) -> tuple[OutingService, FakeOutingParticipants, FakePubSub]:
    participants = FakeOutingParticipants()
    pubsub = pubsub or _OrderedPubSub(participants)
    service = OutingService(
        FakeOutingRepository([ANNA, BIEL], participants),
        FakeEventRepository([]),
        lambda: NOW,
        participants=participants,
        pubsub=pubsub,
    )
    return service, participants, pubsub


async def _create(service: OutingService) -> uuid.UUID:
    details = await service.create(
        ANNA.id,
        title="Perseides al Montsec",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
    )
    return details.outing.id


async def test_tg668_leaving_announces_the_lost_chat_room_after_removing() -> None:
    service, participants, pubsub = _service()
    outing_id = await _create(service)
    await service.join(BIEL.id, outing_id)

    await service.leave(BIEL.id, outing_id, google_sub=BIEL_SUB)

    assert pubsub.published == [
        (
            room_revocation_channel(BIEL_SUB),
            json.dumps({"room": chat_outing_room(outing_id)}),
        )
    ]
    assert isinstance(pubsub, _OrderedPubSub)
    assert pubsub.still_participating == [False]  # the removal came first
    assert not await participants.is_participant(BIEL.id, outing_id)


async def test_tg668_a_failed_announcement_keeps_the_leave_and_is_logged(
    caplog: pytest.LogCaptureFixture,
) -> None:
    service, participants, pubsub = _service(FakePubSub())
    outing_id = await _create(service)
    await service.join(BIEL.id, outing_id)
    pubsub.fail(error=ExternalServiceError("PUBSUB_UNAVAILABLE"))

    with caplog.at_level(logging.WARNING):
        await service.leave(BIEL.id, outing_id, google_sub=BIEL_SUB)  # no raise

    assert not await participants.is_participant(BIEL.id, outing_id)
    assert any(r.levelno == logging.WARNING for r in caplog.records)


async def test_tg668_the_author_cannot_leave_and_nothing_is_announced() -> None:
    service, participants, pubsub = _service()
    outing_id = await _create(service)

    with pytest.raises(ConflictError) as error:
        await service.leave(ANNA.id, outing_id, google_sub="google-anna")

    assert error.value.code == OUTING_AUTHOR_CANNOT_LEAVE
    assert pubsub.published == []
    assert await participants.is_participant(ANNA.id, outing_id)


async def test_tg668_leaving_an_unknown_outing_announces_nothing() -> None:
    service, _, pubsub = _service()

    with pytest.raises(NotFoundError):
        await service.leave(BIEL.id, uuid.uuid7(), google_sub=BIEL_SUB)

    assert pubsub.published == []


async def test_tg668_joining_an_outing_announces_nothing() -> None:
    service, _, pubsub = _service()
    outing_id = await _create(service)

    await service.join(BIEL.id, outing_id)

    assert pubsub.published == []
