"""The in-memory delivery log keeps the contract of the SQL one (TG-75)."""

import uuid

from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import DeliveryStatus
from tests.fakes.reminders import InMemoryReminderDeliveryLog

USER = uuid.uuid7()
EVENT = uuid.uuid7()


async def test_tg75_claim_inserts_once_per_user_event_and_lead_time() -> None:
    log = InMemoryReminderDeliveryLog()

    assert await log.claim(USER, EVENT, LeadTime.ONE_DAY, DeliveryStatus.SENT)
    assert not await log.claim(USER, EVENT, LeadTime.ONE_DAY, DeliveryStatus.SKIPPED)
    assert await log.claim(USER, EVENT, LeadTime.ONE_HOUR, DeliveryStatus.SENT)
    assert log.entries[(USER, EVENT, LeadTime.ONE_DAY)] is DeliveryStatus.SENT


async def test_tg75_recorded_lists_every_status_of_the_event() -> None:
    log = InMemoryReminderDeliveryLog()
    await log.claim(USER, EVENT, LeadTime.ONE_DAY, DeliveryStatus.SKIPPED)
    await log.claim(USER, EVENT, LeadTime.SEVEN_DAYS, DeliveryStatus.FAILED)
    await log.claim(USER, uuid.uuid7(), LeadTime.ONE_HOUR, DeliveryStatus.SENT)

    assert await log.recorded(EVENT) == {USER: {LeadTime.ONE_DAY, LeadTime.SEVEN_DAYS}}


async def test_tg75_mark_failed_changes_the_status() -> None:
    log = InMemoryReminderDeliveryLog()
    await log.claim(USER, EVENT, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    await log.mark_failed(USER, EVENT, LeadTime.ONE_DAY)

    assert log.entries[(USER, EVENT, LeadTime.ONE_DAY)] is DeliveryStatus.FAILED
