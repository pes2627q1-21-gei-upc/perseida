"""TG-73 (task #447): FcmPushNotifier, the FCM implementation of PushNotifier.

Contract fixed here: ``FcmPushNotifier(push_service, sender_names, preferences)`` where
``sender_names`` has ``async display_name(user_id) -> str | None`` (protocol
``SenderNameLookup`` in the same module). Title = display name of the sender, or
``Perseida`` if unknown/blank (or the lookup fails). Body = the message text; if
longer than 100 characters it is cut to 99 characters plus ``…`` (100 in total).
Data = ``{"conversation_id": <id>}``. Best effort: nothing is ever raised and
logs carry no token.
"""

import logging
import uuid
from datetime import UTC, datetime

import pytest

from app.application.devices.device_service import PushService
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import Platform, PushNotification
from app.domain.direct_chat.models import DirectMessage
from app.domain.direct_chat.ports import PushNotifier
from app.domain.notifications.models import NotificationPreference
from app.infrastructure.direct_chat.fcm_push_notifier import (
    FcmPushNotifier,
    SenderNameLookup,
)
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry
from tests.fakes.notifications import FakeNotificationPreferenceRepository

SENDER = uuid.uuid7()
RECIPIENT = uuid.uuid7()
CONVERSATION = uuid.uuid7()


class FakeSenderNames:
    def __init__(self, names: dict[uuid.UUID, str | None] | None = None) -> None:
        self.names = names if names is not None else {SENDER: "Ana"}
        self.fail = False

    async def display_name(self, user_id: uuid.UUID) -> str | None:
        if self.fail:
            raise RuntimeError("users database down")
        return self.names.get(user_id)


class SpyPushService:
    """Records send_to_user calls; may raise."""

    def __init__(self) -> None:
        self.calls: list[tuple[uuid.UUID, PushNotification]] = []
        self.raises: Exception | None = None

    async def send_to_user(
        self, user_id: uuid.UUID, notification: PushNotification
    ) -> int:
        self.calls.append((user_id, notification))
        if self.raises is not None:
            raise self.raises
        return 1


def message(text: str = "hola") -> DirectMessage:
    return DirectMessage.create(
        conversation_id=CONVERSATION,
        sender_id=SENDER,
        text=text,
        client_message_id=uuid.uuid4(),
    )


@pytest.fixture
def names() -> FakeSenderNames:
    return FakeSenderNames()


@pytest.fixture
def spy() -> SpyPushService:
    return SpyPushService()


def make(spy: SpyPushService, names: SenderNameLookup) -> FcmPushNotifier:
    return FcmPushNotifier(spy, names, FakeNotificationPreferenceRepository())  # type: ignore[arg-type]


async def test_tg73_notifier_satisfies_the_push_notifier_port(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    notifier: PushNotifier = make(spy, names)
    await notifier.notify(RECIPIENT, message())
    assert len(spy.calls) == 1


async def test_tg73_sends_sender_name_text_and_conversation_id_to_the_recipient(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    await make(spy, names).notify(RECIPIENT, message("Ens veiem al mirador?"))

    assert spy.calls == [
        (
            RECIPIENT,
            PushNotification(
                title="Ana",
                body="Ens veiem al mirador?",
                data={"conversation_id": str(CONVERSATION)},
            ),
        )
    ]


@pytest.mark.parametrize("unknown", [{}, {SENDER: None}, {SENDER: "   "}])
async def test_tg73_title_falls_back_to_perseida_without_a_sender_name(
    spy: SpyPushService, unknown: dict[uuid.UUID, str | None]
) -> None:
    await make(spy, FakeSenderNames(unknown)).notify(RECIPIENT, message())

    assert spy.calls[0][1].title == "Perseida"


async def test_tg73_title_falls_back_to_perseida_if_the_name_lookup_fails(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    names.fail = True

    await make(spy, names).notify(RECIPIENT, message())

    assert spy.calls[0][1].title == "Perseida"


@pytest.mark.parametrize("length", [1, 99, 100])
async def test_tg73_text_up_to_100_characters_is_sent_whole(
    spy: SpyPushService, names: FakeSenderNames, length: int
) -> None:
    text = "a" * length

    await make(spy, names).notify(RECIPIENT, message(text))

    assert spy.calls[0][1].body == text


@pytest.mark.parametrize("length", [101, 150, 1000])
async def test_tg73_longer_text_is_cut_to_100_characters_with_an_ellipsis(
    spy: SpyPushService, names: FakeSenderNames, length: int
) -> None:
    text = "b" * length

    await make(spy, names).notify(RECIPIENT, message(text))

    body = spy.calls[0][1].body
    assert len(body) == 100
    assert body == "b" * 99 + "…"


# TG-73 criteri 10/11: best effort, never propagates, never logs the token.
@pytest.mark.parametrize(
    "boom",
    [
        ExternalServiceError("PUSH_UNAVAILABLE"),
        ExternalServiceError("DATABASE_UNAVAILABLE"),
        RuntimeError("unexpected"),
    ],
)
async def test_tg73_a_failing_push_service_never_propagates(
    spy: SpyPushService,
    names: FakeSenderNames,
    caplog: pytest.LogCaptureFixture,
    boom: Exception,
) -> None:
    spy.raises = boom

    with caplog.at_level(logging.DEBUG):
        await make(spy, names).notify(RECIPIENT, message())

    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1


async def test_tg73_logs_carry_no_device_token_when_fcm_is_down(
    names: FakeSenderNames, caplog: pytest.LogCaptureFixture
) -> None:
    token = "SECRET-fcm-token-0123456789-abcdef"
    registry = InMemoryDeviceRegistry()
    await registry.register(RECIPIENT, token, Platform.ANDROID)
    sender = FakePushSender()
    sender.fail = True
    notifier = FcmPushNotifier(
        PushService(registry, sender), names, FakeNotificationPreferenceRepository()
    )

    with caplog.at_level(logging.DEBUG):
        await notifier.notify(RECIPIENT, message())

    assert token not in caplog.text
    assert [r for r in caplog.records if r.levelno == logging.WARNING]


async def test_tg73_end_to_end_with_the_real_push_service_sends_to_every_device(
    names: FakeSenderNames,
) -> None:
    registry = InMemoryDeviceRegistry()
    await registry.register(RECIPIENT, "tok-android-1", Platform.ANDROID)
    await registry.register(RECIPIENT, "tok-ios-0001", Platform.IOS)
    sender = FakePushSender()
    notifier = FcmPushNotifier(
        PushService(registry, sender), names, FakeNotificationPreferenceRepository()
    )

    await notifier.notify(RECIPIENT, message("hola"))

    assert len(sender.calls) == 1
    tokens, notification = sender.calls[0]
    assert sorted(tokens) == ["tok-android-1", "tok-ios-0001"]
    assert notification.title == "Ana"
    assert notification.data == {"conversation_id": str(CONVERSATION)}


async def test_tg73_a_recipient_without_devices_sends_nothing(
    names: FakeSenderNames,
) -> None:
    sender = FakePushSender()
    notifier = FcmPushNotifier(
        PushService(InMemoryDeviceRegistry(), sender),
        names,
        FakeNotificationPreferenceRepository(),
    )

    await notifier.notify(RECIPIENT, message())

    assert sender.calls == []


# --- TG-879: the recipient can turn off the notices of direct messages ----------


def preference(user_id: uuid.UUID, *, direct_messages: bool) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=user_id,
        categories=[],
        lead_times=[],
        now=datetime(2026, 12, 14, tzinfo=UTC),
        direct_messages=direct_messages,
    )


async def test_tg879_no_push_when_the_recipient_turned_direct_messages_off(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    preferences = FakeNotificationPreferenceRepository(
        preference(RECIPIENT, direct_messages=False)
    )

    await FcmPushNotifier(spy, names, preferences).notify(RECIPIENT, message())  # type: ignore[arg-type]

    assert spy.calls == []


async def test_tg879_pushes_when_the_recipient_keeps_direct_messages_on(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    preferences = FakeNotificationPreferenceRepository(
        preference(RECIPIENT, direct_messages=True)
    )

    await FcmPushNotifier(spy, names, preferences).notify(RECIPIENT, message())  # type: ignore[arg-type]

    assert [user for user, _ in spy.calls] == [RECIPIENT]


async def test_tg879_the_switch_of_the_sender_does_not_matter(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    preferences = FakeNotificationPreferenceRepository(
        preference(SENDER, direct_messages=False)
    )

    await FcmPushNotifier(spy, names, preferences).notify(RECIPIENT, message())  # type: ignore[arg-type]

    assert [user for user, _ in spy.calls] == [RECIPIENT]


class BrokenPreferences(FakeNotificationPreferenceRepository):
    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        raise RuntimeError("database down")


async def test_tg879_no_push_and_one_warning_if_the_switch_cannot_be_read(
    spy: SpyPushService,
    names: FakeSenderNames,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Someone who turned it off is never pushed; the message is stored anyway.
    notifier = FcmPushNotifier(spy, names, BrokenPreferences())  # type: ignore[arg-type]

    with caplog.at_level(logging.DEBUG):
        await notifier.notify(RECIPIENT, message())

    assert spy.calls == []
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1


async def test_tg949_a_photo_without_text_is_announced_with_a_camera(
    spy: SpyPushService, names: FakeSenderNames
) -> None:
    photo = DirectMessage.create(
        conversation_id=CONVERSATION,
        sender_id=SENDER,
        text="",
        client_message_id=uuid.uuid4(),
        image_path="chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0e.jpg",
    )

    await make(spy, names).notify(RECIPIENT, photo)

    assert spy.calls[0][1].body == "\U0001f4f7"
