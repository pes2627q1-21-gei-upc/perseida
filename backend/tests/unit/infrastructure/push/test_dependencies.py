"""TG-73 (task #447): build_push_sender and DisabledPushSender.

Contract fixed here:
- ``build_push_sender(settings) -> PushSender``, in the module
  ``app.infrastructure.push.dependencies``.
- Without credentials, or with credentials the SDK cannot use (not JSON, not a
  service account), it returns a ``DisabledPushSender`` (module
  ``app.infrastructure.push.disabled_sender``) and logs ONE warning at build time
  (never the credentials). The API still starts (criteri 10).
- ``DisabledPushSender.send`` returns ``{token: TRANSIENT_ERROR}``: PushService then
  neither purges nor counts, and nothing is logged on each send.
- With usable credentials the Firebase app is created by the module-level seam
  ``_initialize_app(credentials_info: dict[str, Any]) -> firebase_admin.App``
  (monkeypatched here: no real Firebase) and a ``FirebasePushSender`` is returned.
"""

import logging
import uuid
from typing import Any

import pytest
from app.infrastructure.push.config import PushSettings
from app.infrastructure.push.dependencies import build_push_sender
from app.infrastructure.push.disabled_sender import DisabledPushSender
from app.infrastructure.push.firebase_sender import FirebasePushSender
from pydantic import SecretStr

from app.application.devices.device_service import PushService
from app.domain.devices.models import Platform, PushNotification, PushResult
from app.infrastructure.push import dependencies
from tests.fakes.devices import InMemoryDeviceRegistry

NOTIFICATION = PushNotification(title="t", body="b")
PRIVATE_MARKER = "PRIVATE-KEY-MARKER-xyz"


def settings(credentials: str | None, **values: Any) -> PushSettings:
    return PushSettings(
        _env_file=None,
        fcm_credentials_json=SecretStr(credentials) if credentials else None,
        **values,
    )


def warnings_of(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.levelno >= logging.WARNING]


def test_tg73_without_credentials_the_sender_is_disabled_with_one_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.DEBUG):
        sender = build_push_sender(settings(None))

    assert isinstance(sender, DisabledPushSender)
    assert len(warnings_of(caplog)) == 1


async def test_tg73_disabled_sender_reports_transient_and_does_not_log_per_send(
    caplog: pytest.LogCaptureFixture,
) -> None:
    sender = build_push_sender(settings(None))
    caplog.clear()

    with caplog.at_level(logging.DEBUG):
        first = await sender.send(["tok-aaaaaa", "tok-bbbbbb"], NOTIFICATION)
        await sender.send(["tok-aaaaaa"], NOTIFICATION)

    assert first == {
        "tok-aaaaaa": PushResult.TRANSIENT_ERROR,
        "tok-bbbbbb": PushResult.TRANSIENT_ERROR,
    }
    assert warnings_of(caplog) == []


async def test_tg73_disabled_sender_makes_push_service_keep_tokens_and_count_zero() -> (
    None
):
    registry = InMemoryDeviceRegistry()
    user = uuid.uuid7()
    await registry.register(user, "tok-aaaaaa", Platform.ANDROID)
    service = PushService(registry, DisabledPushSender())

    assert await service.send_to_user(user, NOTIFICATION) == 0
    assert registry.purged == []
    assert await registry.tokens_of(user) == ["tok-aaaaaa"]


@pytest.mark.parametrize(
    "bad",
    [
        "not json at all " + PRIVATE_MARKER,
        '["a", "list"]',
        '{"type": "service_account", "private_key": "' + PRIVATE_MARKER + '"}',
    ],
    ids=["not-json", "not-an-object", "invalid-service-account"],
)
def test_tg73_unusable_credentials_disable_push_without_leaking_them(
    caplog: pytest.LogCaptureFixture, bad: str
) -> None:
    with caplog.at_level(logging.DEBUG):
        sender = build_push_sender(settings(bad))

    assert isinstance(sender, DisabledPushSender)
    assert len(warnings_of(caplog)) == 1
    assert PRIVATE_MARKER not in caplog.text


def test_tg73_usable_credentials_build_a_firebase_sender(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    received: list[dict[str, Any]] = []
    fake_app: Any = object()

    def fake_initialize(info: dict[str, Any]) -> Any:
        received.append(info)
        return fake_app

    monkeypatch.setattr(dependencies, "_initialize_app", fake_initialize)
    raw = (
        '{"type": "service_account", "project_id": "demo", "k": "'
        + PRIVATE_MARKER
        + '"}'
    )

    with caplog.at_level(logging.DEBUG):
        sender = build_push_sender(settings(raw, fcm_timeout_seconds=3))

    assert isinstance(sender, FirebasePushSender)
    assert received == [
        {"type": "service_account", "project_id": "demo", "k": PRIVATE_MARKER}
    ]
    assert warnings_of(caplog) == []
    assert PRIVATE_MARKER not in caplog.text


def test_tg73_a_failing_firebase_initialization_disables_push(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def boom(info: dict[str, Any]) -> Any:
        raise ValueError("bad key " + PRIVATE_MARKER)

    monkeypatch.setattr(dependencies, "_initialize_app", boom)

    with caplog.at_level(logging.DEBUG):
        sender = build_push_sender(settings('{"type": "service_account"}'))

    assert isinstance(sender, DisabledPushSender)
    assert len(warnings_of(caplog)) == 1
    assert PRIVATE_MARKER not in caplog.text


def test_tg73_close_push_sender_deletes_the_firebase_app(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app = object()
    deleted: list[object] = []
    monkeypatch.setattr(dependencies.firebase_admin, "get_app", lambda name: app)
    monkeypatch.setattr(dependencies.firebase_admin, "delete_app", deleted.append)

    dependencies.close_push_sender()

    assert deleted == [app]


def test_tg73_close_push_sender_without_an_app_does_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    deleted: list[object] = []

    def missing(name: str) -> None:
        raise ValueError("no app")

    monkeypatch.setattr(dependencies.firebase_admin, "get_app", missing)
    monkeypatch.setattr(dependencies.firebase_admin, "delete_app", deleted.append)

    dependencies.close_push_sender()

    assert deleted == []


def test_tg73_close_push_sender_never_raises_and_logs_a_warning(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(app: object) -> None:
        raise RuntimeError(PRIVATE_MARKER)

    monkeypatch.setattr(dependencies.firebase_admin, "get_app", lambda name: object())
    monkeypatch.setattr(dependencies.firebase_admin, "delete_app", broken)

    with caplog.at_level(logging.DEBUG):
        dependencies.close_push_sender()

    assert len(warnings_of(caplog)) == 1
    assert PRIVATE_MARKER not in caplog.text
