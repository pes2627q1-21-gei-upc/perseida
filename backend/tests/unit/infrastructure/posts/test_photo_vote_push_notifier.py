"""FcmPhotoVoteNotifier (TG-877): the push to the author of a voted photo."""

import logging
import uuid
from datetime import UTC, datetime

import pytest

from app.application.devices.device_service import PushService
from app.domain.devices.models import Platform
from app.domain.notifications.models import NotificationPreference
from app.domain.posts.ports import PhotoVoteNotifier
from app.domain.shared.language import Language
from app.domain.users.models import User
from app.infrastructure.posts.push_notifier import FcmPhotoVoteNotifier
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry
from tests.fakes.direct_chat import InMemoryUserBlockRepository
from tests.fakes.notifications import FakeNotificationPreferenceRepository
from tests.fakes.users import InMemoryUserRepository

TOKEN = "token-of-the-author"
EVENT = uuid.uuid7()


def _user(name: str, language: Language = Language.CA) -> User:
    user = User.create(
        google_sub=f"sub-{name}",
        email=f"{name}@example.test",
        display_name=name.title(),
    )
    return user.model_copy(update={"preferred_language": language})


VOTER = _user("ada")
AUTHOR = _user("grace", Language.ES)


def _preference(user_id: uuid.UUID, *, photo_votes: bool) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=user_id,
        categories=[],
        lead_times=[],
        now=datetime(2026, 12, 14, tzinfo=UTC),
        photo_votes=photo_votes,
    )


class World:
    def __init__(
        self,
        *preferences: NotificationPreference,
        users: tuple[User, ...] = (VOTER, AUTHOR),
    ) -> None:
        self.registry = InMemoryDeviceRegistry()
        self.sender = FakePushSender()
        self.blocks = InMemoryUserBlockRepository()
        self.notifier: PhotoVoteNotifier = FcmPhotoVoteNotifier(
            PushService(self.registry, self.sender),
            InMemoryUserRepository(*users),
            FakeNotificationPreferenceRepository(*preferences),
            self.blocks,
        )

    async def notify(self) -> None:
        await self.registry.register(AUTHOR.id, TOKEN, Platform.ANDROID)
        await self.notifier.new_vote(VOTER.id, AUTHOR.id, EVENT)


async def test_tg877_pushes_to_the_author_in_their_language() -> None:
    world = World()

    await world.notify()

    [(tokens, notice)] = world.sender.calls
    assert tokens == [TOKEN]
    assert notice.body == "Ada ha votado tu foto."
    assert notice.data == {"type": "photo_vote", "event_id": str(EVENT)}


async def test_tg877_no_push_when_the_author_turned_it_off() -> None:
    world = World(_preference(AUTHOR.id, photo_votes=False))

    await world.notify()

    assert world.sender.calls == []


async def test_tg877_the_switch_of_the_voter_does_not_matter() -> None:
    world = World(_preference(VOTER.id, photo_votes=False))

    await world.notify()

    assert len(world.sender.calls) == 1


async def test_tg877_no_push_to_an_account_that_is_gone() -> None:
    world = World(users=(VOTER,))

    await world.notify()

    assert world.sender.calls == []


async def test_tg877_a_voter_that_cannot_be_found_is_someone() -> None:
    world = World(users=(AUTHOR,))

    await world.notify()

    assert world.sender.calls[0][1].body == "Alguien ha votado tu foto."


class BrokenPreferences(FakeNotificationPreferenceRepository):
    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        raise RuntimeError("database down")


async def test_tg877_a_failure_never_propagates_and_sends_nothing(
    caplog: pytest.LogCaptureFixture,
) -> None:
    sender = FakePushSender()
    notifier = FcmPhotoVoteNotifier(
        PushService(InMemoryDeviceRegistry(), sender),
        InMemoryUserRepository(VOTER, AUTHOR),
        BrokenPreferences(),
        InMemoryUserBlockRepository(),
    )

    with caplog.at_level(logging.DEBUG):
        await notifier.new_vote(VOTER.id, AUTHOR.id, EVENT)

    assert sender.calls == []
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1


async def test_tg877_no_push_when_the_author_blocked_the_voter() -> None:
    world = World()
    world.blocks.blocks.add((AUTHOR.id, VOTER.id))

    await world.notify()

    assert world.sender.calls == []


async def test_tg877_a_block_by_the_voter_does_not_silence_the_author() -> None:
    world = World()
    world.blocks.blocks.add((VOTER.id, AUTHOR.id))

    await world.notify()

    assert len(world.sender.calls) == 1


class BrokenBlocks(InMemoryUserBlockRepository):
    async def is_blocked(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> bool:
        raise RuntimeError("database down")


async def test_tg877_without_knowing_the_blocks_nothing_is_sent(
    caplog: pytest.LogCaptureFixture,
) -> None:
    sender = FakePushSender()
    registry = InMemoryDeviceRegistry()
    await registry.register(AUTHOR.id, TOKEN, Platform.ANDROID)
    notifier = FcmPhotoVoteNotifier(
        PushService(registry, sender),
        InMemoryUserRepository(VOTER, AUTHOR),
        FakeNotificationPreferenceRepository(),
        BrokenBlocks(),
    )

    with caplog.at_level(logging.DEBUG):
        await notifier.new_vote(VOTER.id, AUTHOR.id, EVENT)

    assert sender.calls == []
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
