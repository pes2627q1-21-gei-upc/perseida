"""OutingService: last-write-wins on edit and delete and an idempotent create
with ``client_id`` (TG-66, tasca 787). In-memory fakes; the fake repository
applies the conditional write the SQL one does."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.outings.outing_service import OutingService
from app.application.shared.errors import ForbiddenError
from app.domain.outings.errors import OUTING_STARTS_IN_PAST
from app.domain.outings.models import OutingAuthor, OutingChanges
from app.domain.shared.errors import NotFoundError, StaleWriteError, ValidationError
from app.domain.shared.location import Location
from tests.fakes.events import FakeEventRepository
from tests.fakes.outings import FakeOutingParticipants, FakeOutingRepository
from tests.fakes.pubsub import FakePubSub

CREATED = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
ANNA = OutingAuthor(id=uuid.uuid7(), display_name="Anna", avatar_url=None)
BIEL = OutingAuthor(id=uuid.uuid7(), display_name="Biel", avatar_url=None)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)
OLD = datetime(2000, 1, 1, tzinfo=UTC)


class Clock:
    """The server time, moved by the test."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def _service(
    participants: FakeOutingParticipants | None = None,
) -> tuple[OutingService, FakeOutingRepository, Clock]:
    clock = Clock(CREATED)
    participants = participants or FakeOutingParticipants()
    repository = FakeOutingRepository([ANNA, BIEL], participants)
    service = OutingService(
        repository,
        FakeEventRepository(),
        clock,
        participants=participants,
        pubsub=FakePubSub(),
    )
    return service, repository, clock


async def _create(
    service: OutingService,
    author: OutingAuthor = ANNA,
    client_id: uuid.UUID | None = None,
) -> uuid.UUID:
    details = await service.create(
        author.id,
        title="Perseides al Montsec",
        description="",
        starts_at=CREATED + timedelta(days=1),
        ends_at=CREATED + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
        client_id=client_id,
    )
    return details.outing.id


# --- update ---------------------------------------------------------------------


async def test_tg66_an_edit_made_offline_keeps_the_client_time() -> None:
    service, repository, clock = _service()
    outing_id = await _create(service)
    clock.now = CREATED + timedelta(hours=1)
    client_time = CREATED + timedelta(minutes=30)

    details = await service.update(
        ANNA.id,
        outing_id,
        OutingChanges(title="Editat sense connexió"),
        client_updated_at=client_time,
    )

    assert details.outing.updated_at == client_time
    assert repository.outings[outing_id].title == "Editat sense connexió"
    assert repository.outings[outing_id].updated_at == client_time


async def test_tg66_an_edit_older_than_the_stored_outing_is_stale() -> None:
    service, repository, clock = _service()
    outing_id = await _create(service)
    stored = repository.outings[outing_id]
    clock.now = CREATED + timedelta(hours=1)

    with pytest.raises(StaleWriteError) as error:
        await service.update(
            ANNA.id,
            outing_id,
            OutingChanges(title="Edició antiga"),
            client_updated_at=CREATED - timedelta(minutes=1),
        )

    assert error.value.code == "STALE_WRITE"
    assert error.value.current.outing == stored
    assert error.value.current.author == ANNA
    assert repository.outings[outing_id] == stored


async def test_tg66_an_edit_with_a_clock_ahead_is_stamped_with_the_server_time() -> (
    None
):
    service, _, clock = _service()
    outing_id = await _create(service)
    clock.now = CREATED + timedelta(hours=1)

    details = await service.update(
        ANNA.id,
        outing_id,
        OutingChanges(title="Rellotge avançat"),
        client_updated_at=CREATED + timedelta(days=7),
    )

    assert details.outing.updated_at == clock.now


async def test_tg66_an_edit_without_client_time_is_stamped_now_as_before() -> None:
    service, _, clock = _service()
    outing_id = await _create(service)
    clock.now = CREATED + timedelta(hours=1)

    details = await service.update(ANNA.id, outing_id, OutingChanges(title="En línia"))

    assert details.outing.updated_at == clock.now


async def test_tg66_a_start_in_the_past_is_judged_with_the_server_time() -> None:
    # La regla «no començar en el passat» fa servir l'hora real, no la del client:
    # l'inici és posterior a l'hora del client però anterior a la del servidor.
    service, repository, clock = _service()
    outing_id = await _create(service)
    stored = repository.outings[outing_id]
    clock.now = CREATED + timedelta(hours=2)
    starts_at = CREATED + timedelta(hours=1)

    with pytest.raises(ValidationError) as error:
        await service.update(
            ANNA.id,
            outing_id,
            OutingChanges(starts_at=starts_at, ends_at=starts_at + timedelta(hours=1)),
            client_updated_at=CREATED + timedelta(minutes=30),
        )

    assert error.value.code == OUTING_STARTS_IN_PAST
    assert repository.outings[outing_id] == stored


async def test_tg66_a_start_after_the_server_time_is_accepted_offline() -> None:
    service, _, clock = _service()
    outing_id = await _create(service)
    clock.now = CREATED + timedelta(hours=2)
    starts_at = CREATED + timedelta(hours=3)

    details = await service.update(
        ANNA.id,
        outing_id,
        OutingChanges(starts_at=starts_at, ends_at=starts_at + timedelta(hours=1)),
        client_updated_at=CREATED + timedelta(minutes=30),
    )

    assert details.outing.starts_at == starts_at
    assert details.outing.updated_at == CREATED + timedelta(minutes=30)


# --- delete ---------------------------------------------------------------------


async def test_tg66_a_delete_newer_than_the_stored_outing_removes_it() -> None:
    service, repository, clock = _service()
    outing_id = await _create(service)
    clock.now = CREATED + timedelta(hours=1)

    await service.delete(
        ANNA.id, outing_id, client_updated_at=CREATED + timedelta(minutes=1)
    )

    assert outing_id not in repository.outings


async def test_tg66_a_delete_older_than_the_stored_outing_is_stale() -> None:
    service, repository, clock = _service()
    outing_id = await _create(service)
    stored = repository.outings[outing_id]
    clock.now = CREATED + timedelta(hours=1)

    with pytest.raises(StaleWriteError) as error:
        await service.delete(
            ANNA.id, outing_id, client_updated_at=CREATED - timedelta(minutes=1)
        )

    assert error.value.current.outing == stored
    assert repository.outings[outing_id] == stored


async def test_tg66_a_delete_without_client_time_is_applied_as_before() -> None:
    service, repository, _ = _service()
    outing_id = await _create(service)

    await service.delete(ANNA.id, outing_id)

    assert outing_id not in repository.outings


# --- order of the checks: 404 and 403 before last-write-wins -------------------


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg66_an_unknown_outing_is_404_even_with_an_old_client_time(
    operation: str,
) -> None:
    service, _, _ = _service()

    with pytest.raises(NotFoundError):
        if operation == "update":
            await service.update(
                ANNA.id, uuid.uuid7(), OutingChanges(title="x"), client_updated_at=OLD
            )
        else:
            await service.delete(ANNA.id, uuid.uuid7(), client_updated_at=OLD)


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg66_an_outing_of_another_author_is_403_even_with_an_old_client_time(
    operation: str,
) -> None:
    service, repository, _ = _service()
    outing_id = await _create(service, BIEL)
    stored = repository.outings[outing_id]

    with pytest.raises(ForbiddenError):
        if operation == "update":
            await service.update(
                ANNA.id, outing_id, OutingChanges(title="x"), client_updated_at=OLD
            )
        else:
            await service.delete(ANNA.id, outing_id, client_updated_at=OLD)
    assert repository.outings[outing_id] == stored


# --- create with client_id ------------------------------------------------------


async def test_tg66_a_repeated_create_returns_the_outing_of_its_client_id() -> None:
    participants = FakeOutingParticipants()
    service, repository, _ = _service(participants)
    client_id = uuid.uuid4()

    first = await _create(service, client_id=client_id)
    second = await _create(service, client_id=client_id)

    assert second == first
    assert list(repository.outings) == [first]
    assert list(participants.joined) == [(ANNA.id, first)]


async def test_tg66_the_client_id_of_another_author_does_not_collide() -> None:
    service, repository, _ = _service()
    client_id = uuid.uuid4()

    mine = await _create(service, ANNA, client_id)
    theirs = await _create(service, BIEL, client_id)

    assert mine != theirs
    assert len(repository.outings) == 2


async def test_tg66_creates_without_client_id_are_never_merged() -> None:
    service, repository, _ = _service()

    await _create(service)
    await _create(service)

    assert len(repository.outings) == 2


async def test_tg66_a_repeated_create_returns_the_outing_even_once_it_has_started() -> (
    None
):
    # Decisió de Raquel (04/12/2026): es busca per client_id abans de validar, i
    # el reenviament retorna la sortida existent encara que ja hagi començat.
    service, repository, clock = _service()
    client_id = uuid.uuid4()
    first = await _create(service, client_id=client_id)
    clock.now = CREATED + timedelta(days=2)

    again = await _create(service, client_id=client_id)

    assert again == first
    assert list(repository.outings) == [first]
