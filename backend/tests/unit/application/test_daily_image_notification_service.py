"""DailyImageNotificationService (TG-878): once a day, only with today's picture."""

import logging
import uuid
from datetime import UTC, date, datetime
from typing import Any

import pytest
from app.application.notifications.daily_image_notification_service import (
    DailyImageNotificationService,
)
from app.domain.notifications.daily_image import Recipient

from app.application.devices.device_service import PushService
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import Platform
from app.domain.shared.language import Language
from tests.fakes.daily_image import (
    FailingFor,
    FakeDailyImageAudience,
    FakeDailyImageLog,
    FakeDailyImageSource,
)
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry

DAY = date(2026, 12, 14)
NOON = datetime(2026, 12, 14, 11, 0, tzinfo=UTC)
ADA = Recipient(user_id=uuid.uuid7(), language=Language.CA)
GRACE = Recipient(user_id=uuid.uuid7(), language=Language.ES)


class World:
    def __init__(self, now: datetime = NOON, push: Any = None) -> None:
        self.source = FakeDailyImageSource(DAY)
        self.audience = FakeDailyImageAudience(ADA, GRACE)
        self.log = FakeDailyImageLog()
        self.registry = InMemoryDeviceRegistry()
        self.sender = FakePushSender()
        self.service = DailyImageNotificationService(
            self.source,
            self.audience,
            self.log,
            push or PushService(self.registry, self.sender),
            now=lambda: now,
        )

    async def register_devices(self) -> None:
        await self.registry.register(ADA.user_id, "token-ada", Platform.ANDROID)
        await self.registry.register(GRACE.user_id, "token-grace", Platform.ANDROID)


async def test_tg878_each_recipient_gets_it_in_their_language() -> None:
    world = World()
    await world.register_devices()

    await world.service.run()

    assert {tokens[0]: notice.title for tokens, notice in world.sender.calls} == {
        "token-ada": "Imatge del dia",
        "token-grace": "Imagen del día",
    }


async def test_tg878_it_is_sent_only_once_a_day() -> None:
    world = World()
    await world.register_devices()

    await world.service.run()
    await world.service.run()

    assert len(world.sender.calls) == 2
    assert world.log.days == {DAY}


async def test_tg878_nothing_happens_outside_the_hours() -> None:
    world = World(now=datetime(2026, 12, 14, 3, 0, tzinfo=UTC))
    await world.register_devices()

    await world.service.run()

    assert world.source.calls == 0
    assert world.sender.calls == []
    assert world.log.days == set()


async def test_tg878_it_waits_while_the_picture_is_still_yesterdays() -> None:
    world = World()
    await world.register_devices()
    world.source.day = date(2026, 12, 13)

    await world.service.run()

    assert world.sender.calls == []
    assert world.log.days == set()
    world.source.day = DAY
    await world.service.run()
    assert len(world.sender.calls) == 2


@pytest.mark.parametrize("broken", ["source", "audience"])
async def test_tg878_a_failure_before_sending_is_tried_again(
    broken: str, caplog: pytest.LogCaptureFixture
) -> None:
    world = World()
    await world.register_devices()
    getattr(world, broken).error = ExternalServiceError("APOD_UNAVAILABLE")

    with caplog.at_level(logging.DEBUG):
        await world.service.run()

    assert world.log.days == set()
    assert [r for r in caplog.records if r.levelno == logging.WARNING]
    getattr(world, broken).error = None
    await world.service.run()
    assert len(world.sender.calls) == 2


async def test_tg878_a_failure_with_one_user_does_not_stop_the_rest() -> None:
    push = FailingFor(ADA.user_id)
    world = World(push=push)

    await world.service.run()

    assert push.sent == [GRACE.user_id]
    assert world.log.days == {DAY}


class TakenLog(FakeDailyImageLog):
    """Another run claimed the day between the check and the claim."""

    async def claim(self, day: date) -> bool:
        return False


async def test_tg878_nothing_is_sent_when_another_run_took_the_day() -> None:
    world = World()
    await world.register_devices()
    world.service = DailyImageNotificationService(
        world.source,
        world.audience,
        TakenLog(),
        PushService(world.registry, world.sender),
        now=lambda: NOON,
    )

    await world.service.run()

    assert world.sender.calls == []
