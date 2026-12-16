"""Participants of an outing in OutingService (TG-668, PR 3).

Contract: the author joins on creating the outing and may not leave it; anyone
else joins and leaves, both idempotent; an unknown outing is OUTING_NOT_FOUND.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.outings.outing_service import OutingService
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import OutingAuthor
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.shared.location import Location
from tests.fakes.events import FakeEventRepository
from tests.fakes.outings import FakeOutingParticipants, FakeOutingRepository
from tests.fakes.pubsub import FakePubSub

# Stable code of the 409 (ADR-0018); the constant is added with the feature.
OUTING_AUTHOR_CANNOT_LEAVE = "OUTING_AUTHOR_CANNOT_LEAVE"

NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)
ANNA = OutingAuthor(id=uuid.uuid7(), display_name="Anna", avatar_url=None)
BIEL = OutingAuthor(id=uuid.uuid7(), display_name="Biel", avatar_url=None)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)


def _service() -> tuple[OutingService, FakeOutingParticipants]:
    participants = FakeOutingParticipants()
    service = OutingService(
        FakeOutingRepository([ANNA, BIEL], participants),
        FakeEventRepository([]),
        lambda: NOW,
        participants=participants,
        pubsub=FakePubSub(),
    )
    return service, participants


async def _create(service: OutingService, author: OutingAuthor = ANNA) -> uuid.UUID:
    details = await service.create(
        author.id,
        title="Perseides al Montsec",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
    )
    return details.outing.id


async def test_create_makes_the_author_a_participant() -> None:
    service, participants = _service()

    outing_id = await _create(service)

    assert await participants.is_participant(ANNA.id, outing_id)
    assert participants.joined[(ANNA.id, outing_id)] == NOW


async def test_join_adds_the_user_and_says_it_is_new() -> None:
    service, participants = _service()
    outing_id = await _create(service)

    created = await service.join(BIEL.id, outing_id)

    assert created is True
    assert await participants.is_participant(BIEL.id, outing_id)


async def test_join_is_idempotent_and_keeps_the_first_join() -> None:
    service, participants = _service()
    outing_id = await _create(service)
    await service.join(BIEL.id, outing_id)

    created = await service.join(BIEL.id, outing_id)

    assert created is False
    assert len([key for key in participants.joined if key[1] == outing_id]) == 2


async def test_the_author_joining_again_changes_nothing() -> None:
    service, _ = _service()
    outing_id = await _create(service)

    assert await service.join(ANNA.id, outing_id) is False


async def test_join_of_an_unknown_outing_is_not_found() -> None:
    service, participants = _service()

    with pytest.raises(NotFoundError) as error:
        await service.join(BIEL.id, uuid.uuid7())

    assert error.value.code == OUTING_NOT_FOUND
    assert participants.joined == {}


async def test_leave_removes_the_user() -> None:
    service, participants = _service()
    outing_id = await _create(service)
    await service.join(BIEL.id, outing_id)

    await service.leave(BIEL.id, outing_id, google_sub="google-sub")

    assert not await participants.is_participant(BIEL.id, outing_id)
    assert await participants.is_participant(ANNA.id, outing_id)


async def test_leave_is_idempotent_for_someone_who_never_joined() -> None:
    service, _ = _service()
    outing_id = await _create(service)

    await service.leave(BIEL.id, outing_id, google_sub="google-sub")
    await service.leave(BIEL.id, outing_id, google_sub="google-sub")


async def test_the_author_cannot_leave_her_own_outing() -> None:
    service, participants = _service()
    outing_id = await _create(service)

    with pytest.raises(ConflictError) as error:
        await service.leave(ANNA.id, outing_id, google_sub="google-sub")

    assert error.value.code == OUTING_AUTHOR_CANNOT_LEAVE
    assert await participants.is_participant(ANNA.id, outing_id)


async def test_leave_of_an_unknown_outing_is_not_found() -> None:
    service, _ = _service()

    with pytest.raises(NotFoundError) as error:
        await service.leave(BIEL.id, uuid.uuid7(), google_sub="google-sub")

    assert error.value.code == OUTING_NOT_FOUND


async def test_participating_returns_only_the_outings_the_user_joined() -> None:
    service, _ = _service()
    hers = await _create(service, ANNA)
    his = await _create(service, BIEL)
    await service.join(BIEL.id, hers)

    assert await service.participating(BIEL.id, [hers, his]) == {hers, his}
    assert await service.participating(ANNA.id, [hers, his]) == {hers}
    assert await service.participating(ANNA.id, []) == set()
