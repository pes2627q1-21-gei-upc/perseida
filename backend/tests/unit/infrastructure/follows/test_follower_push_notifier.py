"""FcmFollowerNotifier (TG-876): the push to who has a new follower."""

import logging
import uuid
from datetime import UTC, datetime

import pytest

from app.application.devices.device_service import PushService
from app.domain.devices.models import Platform
from app.domain.follows.ports import FollowerNotifier
from app.domain.notifications.models import NotificationPreference
from app.domain.shared.language import Language
from app.domain.users.models import User
from app.infrastructure.follows.push_notifier import FcmFollowerNotifier
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry
from tests.fakes.notifications import FakeNotificationPreferenceRepository
from tests.fakes.users import InMemoryUserRepository

TOKEN = "token-of-the-followed"


def _user(name: str, language: Language = Language.CA) -> User:
    user = User.create(
        google_sub=f"sub-{name}",
        email=f"{name}@example.test",
        display_name=name.title(),
    )
    return user.model_copy(update={"preferred_language": language})


ADA = _user("ada")
GRACE = _user("grace", Language.ES)


def _preference(user_id: uuid.UUID, *, new_followers: bool) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=user_id,
        categories=[],
        lead_times=[],
        now=datetime(2026, 12, 14, tzinfo=UTC),
        new_followers=new_followers,
    )


class World:
    def __init__(
        self,
        *preferences: NotificationPreference,
        users: tuple[User, ...] = (ADA, GRACE),
    ) -> None:
        self.registry = InMemoryDeviceRegistry()
        self.sender = FakePushSender()
        self.preferences = FakeNotificationPreferenceRepository(*preferences)
        self.notifier: FollowerNotifier = FcmFollowerNotifier(
            PushService(self.registry, self.sender),
            InMemoryUserRepository(*users),
            self.preferences,
        )

    async def notify(self) -> None:
        await self.registry.register(GRACE.id, TOKEN, Platform.ANDROID)
        await self.notifier.new_follower(ADA.id, GRACE.id)


async def test_tg876_pushes_to_the_followed_in_their_language() -> None:
    world = World()

    await world.notify()

    [(tokens, notice)] = world.sender.calls
    assert tokens == [TOKEN]
    assert notice.body == "Ada ha empezado a seguirte."
    assert notice.data == {"type": "new_follower", "user_id": str(ADA.id)}


async def test_tg876_no_push_when_the_followed_turned_it_off() -> None:
    world = World(_preference(GRACE.id, new_followers=False))

    await world.notify()

    assert world.sender.calls == []


async def test_tg876_the_switch_of_the_follower_does_not_matter() -> None:
    world = World(
        _preference(ADA.id, new_followers=False),
        _preference(GRACE.id, new_followers=True),
    )

    await world.notify()

    assert len(world.sender.calls) == 1


async def test_tg876_no_push_to_an_account_that_is_gone() -> None:
    world = World(users=(ADA,))

    await world.notify()

    assert world.sender.calls == []


async def test_tg876_a_follower_that_cannot_be_found_is_someone() -> None:
    world = World(users=(GRACE,))

    await world.notify()

    assert world.sender.calls[0][1].body == "Alguien ha empezado a seguirte."


class BrokenPreferences(FakeNotificationPreferenceRepository):
    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        raise RuntimeError("database down")


async def test_tg876_a_failure_never_propagates_and_sends_nothing(
    caplog: pytest.LogCaptureFixture,
) -> None:
    sender = FakePushSender()
    notifier = FcmFollowerNotifier(
        PushService(InMemoryDeviceRegistry(), sender),
        InMemoryUserRepository(ADA, GRACE),
        BrokenPreferences(),
    )

    with caplog.at_level(logging.DEBUG):
        await notifier.new_follower(ADA.id, GRACE.id)

    assert sender.calls == []
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
