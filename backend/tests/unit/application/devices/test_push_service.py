"""TG-73 (task #440): send a push to every device of a user, purging dead tokens."""

import uuid

import pytest

from app.application.devices.device_service import PushService
from app.application.shared.error_codes import PUSH_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import Platform, PushNotification, PushResult
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry

ALICE = uuid.uuid7()
BOB = uuid.uuid7()
NOTIFICATION = PushNotification(title="Perseides", body="Tonight", data={"k": "v"})


@pytest.fixture
def registry() -> InMemoryDeviceRegistry:
    return InMemoryDeviceRegistry()


@pytest.fixture
def sender() -> FakePushSender:
    return FakePushSender()


@pytest.fixture
def service(registry: InMemoryDeviceRegistry, sender: FakePushSender) -> PushService:
    return PushService(registry, sender)


async def _register(
    registry: InMemoryDeviceRegistry, user: uuid.UUID, *tokens: str
) -> None:
    for token in tokens:
        await registry.register(user, token, Platform.ANDROID)


def test_push_unavailable_code_is_stable() -> None:
    # TG-73 criteri 3: codi del 503 de l'endpoint de prova
    assert PUSH_UNAVAILABLE == "PUSH_UNAVAILABLE"


async def test_sends_to_every_token_of_the_user_only(
    service: PushService, registry: InMemoryDeviceRegistry, sender: FakePushSender
) -> None:
    # TG-73 criteri 3
    await _register(registry, ALICE, "a1", "a2")
    await _register(registry, BOB, "b1")

    sent = await service.send_to_user(ALICE, NOTIFICATION)

    assert sent == 2
    assert len(sender.calls) == 1
    tokens, notification = sender.calls[0]
    assert sorted(tokens) == ["a1", "a2"]
    assert notification == NOTIFICATION


async def test_user_without_tokens_returns_zero_and_does_not_call_the_sender(
    service: PushService, sender: FakePushSender
) -> None:
    # TG-73 criteri 3
    assert await service.send_to_user(ALICE, NOTIFICATION) == 0
    assert sender.calls == []


async def test_invalid_tokens_are_purged_and_the_rest_kept(
    service: PushService, registry: InMemoryDeviceRegistry, sender: FakePushSender
) -> None:
    # TG-73 criteri 7: purga dels tokens que FCM rebutja
    await _register(registry, ALICE, "good", "dead")
    sender.results["dead"] = PushResult.INVALID_TOKEN

    sent = await service.send_to_user(ALICE, NOTIFICATION)

    assert sent == 1
    assert await registry.tokens_of(ALICE) == ["good"]
    assert registry.purged == [["dead"]]


async def test_transient_errors_do_not_delete_tokens(
    service: PushService, registry: InMemoryDeviceRegistry, sender: FakePushSender
) -> None:
    # TG-73 criteri 7: un error transitori no esborra res
    await _register(registry, ALICE, "flaky", "good")
    sender.results["flaky"] = PushResult.TRANSIENT_ERROR

    sent = await service.send_to_user(ALICE, NOTIFICATION)

    assert sent == 1
    assert sorted(await registry.tokens_of(ALICE)) == ["flaky", "good"]
    assert registry.purged == []


async def test_sender_failure_is_propagated_and_nothing_is_purged(
    service: PushService, registry: InMemoryDeviceRegistry, sender: FakePushSender
) -> None:
    # TG-73 criteri 10: el cridant decideix (503 a l'endpoint, avís en segon pla)
    await _register(registry, ALICE, "a1")
    sender.fail = True

    with pytest.raises(ExternalServiceError) as error:
        await service.send_to_user(ALICE, NOTIFICATION)

    assert error.value.code == PUSH_UNAVAILABLE
    assert await registry.tokens_of(ALICE) == ["a1"]
