"""TG-73 (task #447): FirebasePushSender, the FCM adapter of PushSender.

Contract fixed here: ``FirebasePushSender(app, *, timeout_seconds=10.0,
send_each=messaging.send_each_async)``. ``send_each`` is called as
``send_each(messages, app=app)`` (one call per chunk of at most 500 messages) and
returns a ``messaging.BatchResponse``. FCM is never reached: ``send_each`` is faked.
"""

import asyncio
import logging
from typing import Any

import pytest
from firebase_admin import exceptions, messaging

from app.application.shared.error_codes import PUSH_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import PushNotification, PushResult
from app.domain.devices.ports import PushSender
from app.infrastructure.push.firebase_sender import FirebasePushSender

APP: Any = object()
NOTIFICATION = PushNotification(
    title="Ana", body="Hola!", data={"conversation_id": "c-1"}
)


def ok() -> messaging.SendResponse:
    return messaging.SendResponse({"name": "projects/p/messages/1"}, None)


def failed(error: Exception) -> messaging.SendResponse:
    return messaging.SendResponse(None, error)


class FakeSendEach:
    """Records every call and answers per token (default: success)."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[messaging.Message], Any]] = []
        self.by_token: dict[str, messaging.SendResponse] = {}
        self.raises: BaseException | None = None
        self.hang = False

    async def __call__(
        self,
        messages: list[messaging.Message],
        dry_run: bool = False,
        app: Any = None,
    ) -> messaging.BatchResponse:
        self.calls.append((messages, app))
        if self.hang:
            await asyncio.sleep(3600)
        if self.raises is not None:
            raise self.raises
        return messaging.BatchResponse(
            [self.by_token.get(m.token, ok()) for m in messages]
        )


@pytest.fixture
def send_each() -> FakeSendEach:
    return FakeSendEach()


@pytest.fixture
def sender(send_each: FakeSendEach) -> FirebasePushSender:
    return FirebasePushSender(APP, send_each=send_each)


def test_tg73_firebase_sender_satisfies_the_push_sender_port(
    sender: FirebasePushSender,
) -> None:
    port: PushSender = sender
    assert port is sender


async def test_tg73_builds_one_message_per_token_with_notification_and_data(
    sender: FirebasePushSender, send_each: FakeSendEach
) -> None:
    result = await sender.send(["tok-aaaaaa", "tok-bbbbbb"], NOTIFICATION)

    assert result == {
        "tok-aaaaaa": PushResult.SENT,
        "tok-bbbbbb": PushResult.SENT,
    }
    assert len(send_each.calls) == 1
    messages, app = send_each.calls[0]
    assert app is APP
    assert [m.token for m in messages] == ["tok-aaaaaa", "tok-bbbbbb"]
    for message in messages:
        assert message.notification is not None
        assert message.notification.title == "Ana"
        assert message.notification.body == "Hola!"
        assert message.data == {"conversation_id": "c-1"}


async def test_tg73_empty_token_list_returns_nothing_without_calling_fcm(
    sender: FirebasePushSender, send_each: FakeSendEach
) -> None:
    assert await sender.send([], NOTIFICATION) == {}
    assert send_each.calls == []


# TG-73 criteri 7: a dead token is reported so it can be purged.
@pytest.mark.parametrize(
    "error",
    [
        messaging.UnregisteredError("Requested entity was not found."),
        exceptions.InvalidArgumentError("The registration token is not valid."),
    ],
    ids=["unregistered", "invalid-argument"],
)
async def test_tg73_dead_token_errors_are_invalid_token(
    sender: FirebasePushSender, send_each: FakeSendEach, error: Exception
) -> None:
    send_each.by_token["tok-dead00"] = failed(error)

    result = await sender.send(["tok-dead00", "tok-live00"], NOTIFICATION)

    assert result == {
        "tok-dead00": PushResult.INVALID_TOKEN,
        "tok-live00": PushResult.SENT,
    }


@pytest.mark.parametrize(
    "error",
    [
        messaging.QuotaExceededError("quota"),
        exceptions.InternalError("boom"),
        exceptions.UnavailableError("later"),
        exceptions.DeadlineExceededError("slow"),
        messaging.SenderIdMismatchError("not ours"),
        exceptions.UnauthenticatedError("bad credentials"),
    ],
)
async def test_tg73_any_other_token_error_is_transient_and_keeps_the_token(
    sender: FirebasePushSender, send_each: FakeSendEach, error: Exception
) -> None:
    send_each.by_token["tok-some00"] = failed(error)

    result = await sender.send(["tok-some00"], NOTIFICATION)

    assert result == {"tok-some00": PushResult.TRANSIENT_ERROR}


# TG-73 criteri 10: FCM down never becomes a 500; the caller sees PUSH_UNAVAILABLE.
@pytest.mark.parametrize(
    "boom",
    [
        exceptions.UnavailableError("FCM down"),
        RuntimeError("sdk exploded"),
        OSError("connection reset"),
    ],
)
async def test_tg73_whole_call_failure_is_push_unavailable(
    sender: FirebasePushSender, send_each: FakeSendEach, boom: Exception
) -> None:
    send_each.raises = boom

    with pytest.raises(ExternalServiceError) as raised:
        await sender.send(["tok-aaaaaa"], NOTIFICATION)

    assert raised.value.code == PUSH_UNAVAILABLE


async def test_tg73_timeout_is_push_unavailable(send_each: FakeSendEach) -> None:
    send_each.hang = True
    sender = FirebasePushSender(APP, timeout_seconds=0.01, send_each=send_each)

    with pytest.raises(ExternalServiceError) as raised:
        await sender.send(["tok-aaaaaa"], NOTIFICATION)

    assert raised.value.code == PUSH_UNAVAILABLE


async def test_tg73_cancellation_is_not_swallowed(send_each: FakeSendEach) -> None:
    send_each.raises = asyncio.CancelledError()
    sender = FirebasePushSender(APP, send_each=send_each)

    with pytest.raises(asyncio.CancelledError):
        await sender.send(["tok-aaaaaa"], NOTIFICATION)


# FCM accepts at most 500 messages per call.
@pytest.mark.parametrize(
    "count,chunks", [(1, [1]), (500, [500]), (501, [500, 1]), (1200, [500, 500, 200])]
)
async def test_tg73_tokens_are_sent_in_chunks_of_at_most_500(
    sender: FirebasePushSender,
    send_each: FakeSendEach,
    count: int,
    chunks: list[int],
) -> None:
    tokens = [f"token-{i:05d}" for i in range(count)]

    result = await sender.send(tokens, NOTIFICATION)

    assert [len(messages) for messages, _ in send_each.calls] == chunks
    assert set(result) == set(tokens)
    assert all(r is PushResult.SENT for r in result.values())


async def test_tg73_a_failing_chunk_fails_the_whole_send(
    send_each: FakeSendEach,
) -> None:
    # The service cannot act on a half result: it gets PUSH_UNAVAILABLE.
    state = {"n": 0}

    async def second_chunk_fails(
        messages: list[messaging.Message], dry_run: bool = False, app: Any = None
    ) -> messaging.BatchResponse:
        state["n"] += 1
        if state["n"] == 2:
            raise exceptions.UnavailableError("FCM down")
        return await send_each(messages, app=app)

    sender = FirebasePushSender(APP, send_each=second_chunk_fails)

    with pytest.raises(ExternalServiceError) as raised:
        await sender.send([f"token-{i:05d}" for i in range(501)], NOTIFICATION)

    assert raised.value.code == PUSH_UNAVAILABLE


# TG-73 criteri 9: never the whole token (nor credentials) in the logs.
async def test_tg73_logs_never_contain_the_whole_token(
    sender: FirebasePushSender,
    send_each: FakeSendEach,
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret_token = "SECRET-fcm-token-0123456789-abcdef"
    send_each.by_token[secret_token] = failed(
        messaging.UnregisteredError(f"token {secret_token} is gone")
    )
    other = "SECRET-other-token-9876543210-uvwxyz"
    send_each.by_token[other] = failed(exceptions.InternalError(f"{other} failed"))

    with caplog.at_level(logging.DEBUG):
        await sender.send([secret_token, other], NOTIFICATION)
        send_each.by_token.clear()
        send_each.raises = exceptions.UnavailableError(f"down for {secret_token}")
        with pytest.raises(ExternalServiceError):
            await sender.send([secret_token], NOTIFICATION)

    assert secret_token not in caplog.text
    assert other not in caplog.text


# TG-75 (#775): the Android channel of the event reminders.
async def test_tg75_an_android_channel_is_set_in_the_android_config(
    sender: FirebasePushSender, send_each: FakeSendEach
) -> None:
    notification = PushNotification(
        title="Lunar event in 1 day",
        body="Tap to see the details.",
        android_channel_id="event-reminders",
    )

    await sender.send(["tok-aaaaaa"], notification)

    message = send_each.calls[0][0][0]
    assert message.android is not None
    assert message.android.notification is not None
    assert message.android.notification.channel_id == "event-reminders"
    # The common notification and data are untouched by the channel.
    assert message.notification is not None
    assert message.notification.title == "Lunar event in 1 day"


async def test_tg75_without_a_channel_there_is_no_android_config(
    sender: FirebasePushSender, send_each: FakeSendEach
) -> None:
    await sender.send(["tok-aaaaaa"], NOTIFICATION)

    assert send_each.calls[0][0][0].android is None
