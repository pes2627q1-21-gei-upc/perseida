"""EventNotificationService with in-memory fakes (TG-75, tasca #773): the run that
sends the reminders and the admin test sending.

Contract fixed here:
``EventNotificationService(events, audience, log, push, now, event_repository)``
(all keyword-friendly); ``run() -> RunSummary`` (frozen ``events_reviewed``,
``sent``, ``skipped``, ``errors``) and ``send_test(event_id, admin_id, language)
-> int``. ``events`` is only asked ``upcoming(7)``.
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import cast

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.application.devices.device_service import PushService
from app.application.events.event_service import EventService
from app.application.notifications.event_notification_service import (
    EventNotificationService,
    RunSummary,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import Platform, PushNotification
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.models import AstronomicalEvent
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.reminders import (
    DeliveryStatus,
    ReminderCandidate,
    build_reminder,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.language import Language
from tests.factories.events import make_event
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry
from tests.fakes.events import FakeEventRepository
from tests.fakes.reminders import InMemoryReminderAudience, InMemoryReminderDeliveryLog

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
LOGGER = "app.application.notifications.event_notification_service"
ANA = uuid.UUID("01a1bd9a-0000-7000-8000-000000000001")
BEA = uuid.UUID("01a1bd9a-0000-7000-8000-000000000002")
ADMIN = uuid.UUID("01a1bd9a-0000-7000-8000-0000000000ff")


def _in(delta: timedelta) -> AstronomicalEvent:
    return make_event(NOW + delta)


def _candidate(
    user_id: uuid.UUID = ANA,
    language: Language = Language.CA,
    lead_times: list[LeadTime] | None = None,
    categories: list[NotificationCategory] | None = None,
) -> ReminderCandidate:
    preference = (
        None
        if lead_times is None
        else NotificationPreference.create(
            user_id=user_id,
            categories=(
                [NotificationCategory.LUNAR] if categories is None else categories
            ),
            lead_times=lead_times,
            location=None,
            radius_km=None,
            now=NOW,
        )
    )
    return ReminderCandidate(
        user_id=user_id, language=language, subscribed=True, preference=preference
    )


class StubEvents:
    """The only thing the service asks of ``EventService``: ``upcoming``."""

    def __init__(self, *events: AstronomicalEvent) -> None:
        self.events = list(events)
        self.days: list[int] = []
        self.error: Exception | None = None

    async def upcoming(self, days: int) -> list[AstronomicalEvent]:
        self.days.append(days)
        if self.error is not None:
            raise self.error
        return list(self.events)


class ScriptedPush:
    """Stands in for ``PushService``: records the sends, fails for some users."""

    def __init__(self) -> None:
        self.sent: list[tuple[uuid.UUID, PushNotification]] = []
        self.errors: dict[uuid.UUID, Exception] = {}
        self.devices = 1

    async def send_to_user(
        self, user_id: uuid.UUID, notification: PushNotification
    ) -> int:
        if user_id in self.errors:
            raise self.errors[user_id]
        self.sent.append((user_id, notification))
        return self.devices


class LostRaceLog(InMemoryReminderDeliveryLog):
    """Another run claims the entry between ``recorded`` and ``claim``."""

    async def recorded(self, event_id: uuid.UUID) -> dict[uuid.UUID, set[LeadTime]]:
        return {}

    async def claim(
        self,
        user_id: uuid.UUID,
        event_id: uuid.UUID,
        lead_time: LeadTime,
        status: DeliveryStatus,
    ) -> bool:
        return False


def _build(
    events: StubEvents,
    audience: InMemoryReminderAudience,
    log: InMemoryReminderDeliveryLog,
    push: ScriptedPush | PushService,
    repository: FakeEventRepository | None = None,
) -> EventNotificationService:
    return EventNotificationService(
        events=cast(EventService, events),  # stub: only ``upcoming`` is used
        audience=audience,
        log=log,
        push=cast(PushService, push),
        now=lambda: NOW,
        event_repository=repository or FakeEventRepository(),
    )


@pytest.fixture
def log() -> InMemoryReminderDeliveryLog:
    return InMemoryReminderDeliveryLog()


@pytest.fixture
def push() -> ScriptedPush:
    return ScriptedPush()


def _entries(
    log: InMemoryReminderDeliveryLog,
) -> dict[tuple[uuid.UUID, LeadTime], DeliveryStatus]:
    return {(user, lead): status for (user, _e, lead), status in log.entries.items()}


async def test_tg75_run_asks_for_the_events_of_the_next_seven_days(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    events = StubEvents()
    service = _build(events, InMemoryReminderAudience(), log, push)

    summary = await service.run()

    assert events.days == [7]
    assert summary == RunSummary(events_reviewed=0, sent=0, skipped=0, errors=0)


def test_tg75_run_summary_is_frozen() -> None:
    summary = RunSummary(events_reviewed=1, sent=1, skipped=0, errors=0)

    with pytest.raises(PydanticValidationError):
        summary.sent = 2  # type: ignore[misc]


async def test_tg75_a_reminder_is_sent_once_in_the_users_language(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    event = _in(timedelta(hours=23))
    audience = InMemoryReminderAudience(_candidate(ANA, Language.ES))
    service = _build(StubEvents(event), audience, log, push)

    summary = await service.run()

    assert push.sent == [(ANA, build_reminder(event, LeadTime.ONE_DAY, Language.ES))]
    assert log.entries == {(ANA, event.id, LeadTime.ONE_DAY): DeliveryStatus.SENT}
    assert summary == RunSummary(events_reviewed=1, sent=1, skipped=0, errors=0)


async def test_tg75_a_second_run_sends_nothing_more(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    event = _in(timedelta(hours=23))
    service = _build(
        StubEvents(event), InMemoryReminderAudience(_candidate()), log, push
    )

    await service.run()
    second = await service.run()

    assert len(push.sent) == 1
    assert second == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=0)


async def test_tg75_an_event_out_of_the_lead_time_is_not_notified(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    # 3 days away with the default (1 day) lead time: not yet.
    service = _build(
        StubEvents(_in(timedelta(days=3))),
        InMemoryReminderAudience(_candidate()),
        log,
        push,
    )

    summary = await service.run()

    assert push.sent == []
    assert log.entries == {}
    assert summary == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=0)


@pytest.mark.parametrize("started", [timedelta(0), -timedelta(minutes=5)])
async def test_tg75_an_event_that_already_started_is_never_notified(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush, started: timedelta
) -> None:
    service = _build(
        StubEvents(_in(started)),
        InMemoryReminderAudience(_candidate()),
        log,
        push,
    )

    summary = await service.run()

    assert push.sent == []
    assert log.entries == {}
    assert summary.sent == 0


async def test_tg75_a_user_without_lead_times_gets_nothing(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate(lead_times=[], categories=[])),
        log,
        push,
    )

    summary = await service.run()

    assert push.sent == []
    assert log.entries == {}
    assert summary == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=0)


async def test_tg75_the_nearest_lead_time_is_sent_and_the_passed_ones_skipped(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    event = _in(timedelta(minutes=30))
    candidate = _candidate(
        lead_times=[LeadTime.ONE_HOUR, LeadTime.ONE_DAY, LeadTime.SEVEN_DAYS]
    )
    service = _build(StubEvents(event), InMemoryReminderAudience(candidate), log, push)

    summary = await service.run()

    assert push.sent == [(ANA, build_reminder(event, LeadTime.ONE_HOUR, Language.CA))]
    assert _entries(log) == {
        (ANA, LeadTime.ONE_HOUR): DeliveryStatus.SENT,
        (ANA, LeadTime.ONE_DAY): DeliveryStatus.SKIPPED,
        (ANA, LeadTime.SEVEN_DAYS): DeliveryStatus.SKIPPED,
    }
    assert summary == RunSummary(events_reviewed=1, sent=1, skipped=2, errors=0)


async def test_tg75_a_lead_time_recorded_by_the_log_is_not_sent_again(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    event = _in(timedelta(hours=23))
    log.entries[(ANA, event.id, LeadTime.ONE_DAY)] = DeliveryStatus.SENT
    service = _build(
        StubEvents(event), InMemoryReminderAudience(_candidate(ANA)), log, push
    )

    summary = await service.run()

    assert push.sent == []
    assert summary.sent == 0


async def test_tg75_a_claim_lost_to_another_run_sends_nothing(
    push: ScriptedPush,
) -> None:
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate()),
        LostRaceLog(),
        push,
    )

    summary = await service.run()

    assert push.sent == []
    assert summary == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=0)


@pytest.mark.parametrize(
    "error",
    [ExternalServiceError("PUSH_UNAVAILABLE"), RuntimeError("boom")],
    ids=["push-unavailable", "unexpected"],
)
async def test_tg75_a_failing_user_is_marked_failed_and_the_others_still_get_it(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush, error: Exception
) -> None:
    event = _in(timedelta(hours=23))
    push.errors[ANA] = error
    service = _build(
        StubEvents(event),
        InMemoryReminderAudience(_candidate(ANA), _candidate(BEA)),
        log,
        push,
    )

    summary = await service.run()

    assert [user for user, _ in push.sent] == [BEA]
    assert log.entries == {
        (ANA, event.id, LeadTime.ONE_DAY): DeliveryStatus.FAILED,
        (BEA, event.id, LeadTime.ONE_DAY): DeliveryStatus.SENT,
    }
    assert summary == RunSummary(events_reviewed=1, sent=1, skipped=0, errors=1)


async def test_tg75_a_failed_reminder_is_not_retried_in_the_next_run(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    push.errors[ANA] = ExternalServiceError("PUSH_UNAVAILABLE")
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate(ANA)),
        log,
        push,
    )
    await service.run()
    del push.errors[ANA]

    second = await service.run()

    assert push.sent == []
    assert second.sent == 0
    assert second.errors == 0


async def test_tg75_zero_devices_reached_is_marked_failed_and_counted_as_error() -> (
    None
):
    # The review changed the decision: a send that reached no device is not a
    # sent reminder. Still not retried (the row stays), but metrics are honest.
    log = InMemoryReminderDeliveryLog()
    sender = FakePushSender()
    push = PushService(InMemoryDeviceRegistry(), sender)
    event = _in(timedelta(hours=23))
    service = _build(
        StubEvents(event), InMemoryReminderAudience(_candidate()), log, push
    )

    summary = await service.run()

    assert sender.calls == []
    assert log.entries == {(ANA, event.id, LeadTime.ONE_DAY): DeliveryStatus.FAILED}
    assert summary == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=1)


async def test_tg75_the_push_goes_to_the_devices_of_the_user_through_push_service() -> (
    None
):
    log = InMemoryReminderDeliveryLog()
    registry = InMemoryDeviceRegistry()
    await registry.register(ANA, "token-ana-0001", Platform.ANDROID)
    sender = FakePushSender()
    event = _in(timedelta(hours=23))
    service = _build(
        StubEvents(event),
        InMemoryReminderAudience(_candidate()),
        log,
        PushService(registry, sender),
    )

    await service.run()

    assert sender.calls == [
        (["token-ana-0001"], build_reminder(event, LeadTime.ONE_DAY, Language.CA))
    ]


async def test_tg75_several_events_are_all_reviewed(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    first, second, far = (
        _in(timedelta(hours=20)),
        _in(timedelta(hours=22)),
        _in(timedelta(days=5)),
    )
    audience = InMemoryReminderAudience(_candidate())
    service = _build(StubEvents(first, second, far), audience, log, push)

    summary = await service.run()

    assert [event.id for event in audience.asked] == [first.id, second.id, far.id]
    assert summary == RunSummary(events_reviewed=3, sent=2, skipped=0, errors=0)


@pytest.mark.parametrize(
    "error",
    [
        ExternalServiceError("DATABASE_UNAVAILABLE"),
        ExternalServiceError("PUSH_UNAVAILABLE"),
    ],
)
async def test_tg75_a_failing_event_lookup_is_an_error_summary_never_an_exception(
    log: InMemoryReminderDeliveryLog,
    push: ScriptedPush,
    error: ExternalServiceError,
) -> None:
    events = StubEvents()
    events.error = error
    service = _build(events, InMemoryReminderAudience(_candidate()), log, push)

    summary = await service.run()

    assert summary == RunSummary(events_reviewed=0, sent=0, skipped=0, errors=1)
    assert push.sent == []


async def test_tg75_the_run_logs_one_structured_record_with_its_counts(
    log: InMemoryReminderDeliveryLog,
    push: ScriptedPush,
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate()),
        log,
        push,
    )

    with caplog.at_level(logging.INFO, logger=LOGGER):
        await service.run()

    records = [r for r in caplog.records if r.name == LOGGER]
    assert len(records) == 1
    record = records[0]
    assert (record.events_reviewed, record.sent) == (1, 1)  # type: ignore[attr-defined]
    assert (record.skipped, record.errors) == (0, 0)  # type: ignore[attr-defined]


# resilience: run() never raises, one failure does not stop the rest ------


class FlakyLog(InMemoryReminderDeliveryLog):
    """Raises for the given users on ``claim`` / ``mark_failed``, or on
    ``recorded`` for the given events."""

    def __init__(self) -> None:
        super().__init__()
        self.claim_fails: set[uuid.UUID] = set()
        self.mark_failed_fails: set[uuid.UUID] = set()
        self.recorded_fails: set[uuid.UUID] = set()

    async def recorded(self, event_id: uuid.UUID) -> dict[uuid.UUID, set[LeadTime]]:
        if event_id in self.recorded_fails:
            raise RuntimeError("recorded down")
        return await super().recorded(event_id)

    async def claim(
        self,
        user_id: uuid.UUID,
        event_id: uuid.UUID,
        lead_time: LeadTime,
        status: DeliveryStatus,
    ) -> bool:
        if user_id in self.claim_fails:
            raise RuntimeError("claim down")
        return await super().claim(user_id, event_id, lead_time, status)

    async def mark_failed(
        self, user_id: uuid.UUID, event_id: uuid.UUID, lead_time: LeadTime
    ) -> None:
        if user_id in self.mark_failed_fails:
            raise RuntimeError("mark_failed down")
        await super().mark_failed(user_id, event_id, lead_time)


class FlakyAudience(InMemoryReminderAudience):
    def __init__(self, *candidates: ReminderCandidate) -> None:
        super().__init__(*candidates)
        self.fails: set[uuid.UUID] = set()

    async def candidates_for(self, event: AstronomicalEvent) -> list[ReminderCandidate]:
        if event.id in self.fails:
            raise RuntimeError("audience down")
        return await super().candidates_for(event)


async def test_tg75_a_claim_that_raises_for_one_user_does_not_stop_the_others(
    push: ScriptedPush,
) -> None:
    flaky = FlakyLog()
    flaky.claim_fails.add(ANA)
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate(ANA), _candidate(BEA)),
        flaky,
        push,
    )

    summary = await service.run()

    assert [user for user, _ in push.sent] == [BEA]
    assert summary == RunSummary(events_reviewed=1, sent=1, skipped=0, errors=1)


async def test_tg75_candidates_that_raise_for_one_event_do_not_stop_the_next(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    first, second = _in(timedelta(hours=20)), _in(timedelta(hours=22))
    audience = FlakyAudience(_candidate())
    audience.fails.add(first.id)
    service = _build(StubEvents(first, second), audience, log, push)

    summary = await service.run()

    assert log.entries == {(ANA, second.id, LeadTime.ONE_DAY): DeliveryStatus.SENT}
    assert summary == RunSummary(events_reviewed=2, sent=1, skipped=0, errors=1)


async def test_tg75_a_recorded_that_raises_for_one_event_does_not_stop_the_next(
    push: ScriptedPush,
) -> None:
    first, second = _in(timedelta(hours=20)), _in(timedelta(hours=22))
    flaky = FlakyLog()
    flaky.recorded_fails.add(first.id)
    service = _build(
        StubEvents(first, second), InMemoryReminderAudience(_candidate()), flaky, push
    )

    summary = await service.run()

    assert [n.data["event_id"] for _, n in push.sent] == [str(second.id)]
    assert summary == RunSummary(events_reviewed=2, sent=1, skipped=0, errors=1)


async def test_tg75_a_mark_failed_that_raises_does_not_abort_the_run(
    push: ScriptedPush,
) -> None:
    flaky = FlakyLog()
    flaky.mark_failed_fails.add(ANA)
    push.errors[ANA] = ExternalServiceError("PUSH_UNAVAILABLE")
    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        InMemoryReminderAudience(_candidate(ANA), _candidate(BEA)),
        flaky,
        push,
    )

    summary = await service.run()

    assert [user for user, _ in push.sent] == [BEA]
    assert summary == RunSummary(events_reviewed=1, sent=1, skipped=0, errors=1)


async def test_tg75_a_failure_is_logged_with_the_event_and_error_class_only(
    push: ScriptedPush, caplog: pytest.LogCaptureFixture
) -> None:
    flaky = FlakyLog()
    flaky.claim_fails.add(ANA)
    event = _in(timedelta(hours=23))
    service = _build(
        StubEvents(event), InMemoryReminderAudience(_candidate(ANA)), flaky, push
    )

    with caplog.at_level(logging.INFO, logger=LOGGER):
        await service.run()

    failure = next(r for r in caplog.records if r.levelno == logging.WARNING)
    assert failure.event_id == str(event.id)  # type: ignore[attr-defined]
    assert failure.error == "RuntimeError"  # type: ignore[attr-defined]
    assert str(ANA) not in caplog.text
    assert sum(1 for r in caplog.records if r.levelno == logging.INFO) == 1


async def test_tg75_a_cancellation_is_never_swallowed(push: ScriptedPush) -> None:
    class Cancelling(InMemoryReminderAudience):
        async def candidates_for(
            self, event: AstronomicalEvent
        ) -> list[ReminderCandidate]:
            raise asyncio.CancelledError

    service = _build(
        StubEvents(_in(timedelta(hours=23))),
        Cancelling(_candidate()),
        InMemoryReminderDeliveryLog(),
        push,
    )

    with pytest.raises(asyncio.CancelledError):
        await service.run()


# upcoming events with no reachable lead time skip the audience load -------


@pytest.mark.parametrize(
    "away",
    [
        pytest.param(timedelta(days=8), id="beyond-seven-days"),
        pytest.param(timedelta(0), id="starts-now"),
        pytest.param(-timedelta(hours=1), id="already-started"),
    ],
)
async def test_tg75_an_event_no_lead_time_can_reach_does_not_load_the_audience(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush, away: timedelta
) -> None:
    audience = InMemoryReminderAudience(_candidate())
    service = _build(StubEvents(_in(away)), audience, log, push)

    summary = await service.run()

    assert audience.asked == []
    assert summary == RunSummary(events_reviewed=1, sent=0, skipped=0, errors=0)


async def test_tg75_an_event_exactly_seven_days_away_still_loads_the_audience(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    audience = InMemoryReminderAudience(_candidate(lead_times=[LeadTime.SEVEN_DAYS]))
    service = _build(StubEvents(_in(timedelta(days=7))), audience, log, push)

    summary = await service.run()

    assert len(audience.asked) == 1
    assert summary.sent == 1


# send_test --------------------------------------------------------------


async def _send_test(
    event: AstronomicalEvent,
    push: ScriptedPush,
    log: InMemoryReminderDeliveryLog,
    language: Language = Language.EN,
) -> int:
    service = _build(
        StubEvents(),
        InMemoryReminderAudience(_candidate(ANA)),
        log,
        push,
        FakeEventRepository([event]),
    )
    return await service.send_test(event.id, ADMIN, language)


async def test_tg75_send_test_sends_only_to_the_admin_and_claims_nothing(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    event = _in(timedelta(hours=23))

    reached = await _send_test(event, push, log, Language.EN)

    assert reached == 1
    assert push.sent == [(ADMIN, build_reminder(event, LeadTime.ONE_DAY, Language.EN))]
    assert log.entries == {}


async def test_tg75_send_test_returns_the_devices_reached(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    push.devices = 3

    assert await _send_test(_in(timedelta(hours=23)), push, log) == 3


@pytest.mark.parametrize(
    ("away", "expected"),
    [
        pytest.param(timedelta(minutes=30), LeadTime.ONE_HOUR, id="30-min"),
        pytest.param(timedelta(hours=10), LeadTime.ONE_DAY, id="10-hours"),
        pytest.param(timedelta(days=3), LeadTime.SEVEN_DAYS, id="3-days"),
        pytest.param(timedelta(days=10), LeadTime.ONE_DAY, id="none-arrived"),
        pytest.param(-timedelta(hours=1), LeadTime.ONE_DAY, id="already-started"),
    ],
)
async def test_tg75_send_test_uses_the_nearest_arrived_lead_time_or_one_day(
    log: InMemoryReminderDeliveryLog,
    push: ScriptedPush,
    away: timedelta,
    expected: LeadTime,
) -> None:
    event = _in(away)

    await _send_test(event, push, log, Language.CA)

    assert push.sent == [(ADMIN, build_reminder(event, expected, Language.CA))]


async def test_tg75_send_test_of_an_unknown_event_is_not_found(
    log: InMemoryReminderDeliveryLog, push: ScriptedPush
) -> None:
    service = _build(StubEvents(), InMemoryReminderAudience(), log, push)

    with pytest.raises(NotFoundError) as caught:
        await service.send_test(uuid.uuid4(), ADMIN, Language.CA)

    assert caught.value.code == EVENT_NOT_FOUND
    assert push.sent == []
