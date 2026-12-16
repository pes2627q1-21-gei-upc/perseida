"""TG-73 (task #440): register and unregister push devices."""

import logging
import uuid

import pytest

from app.application.devices.device_service import DeviceService
from app.domain.devices.errors import VALIDATION_ERROR
from app.domain.devices.models import Platform
from app.domain.shared.errors import ValidationError
from tests.fakes.devices import InMemoryDeviceRegistry

ALICE = uuid.uuid7()
BOB = uuid.uuid7()
TOKEN = "fcm-token-abcdef123456"


@pytest.fixture
def registry() -> InMemoryDeviceRegistry:
    return InMemoryDeviceRegistry()


@pytest.fixture
def service(registry: InMemoryDeviceRegistry) -> DeviceService:
    return DeviceService(registry)


async def test_register_stores_the_token_of_the_user(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 1
    device = await service.register(ALICE, TOKEN, Platform.ANDROID)

    assert device.user_id == ALICE
    assert await registry.tokens_of(ALICE) == [TOKEN]


async def test_register_twice_is_idempotent_and_renews_updated_at(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 2: una sola fila, updated_at renovat
    first = await service.register(ALICE, TOKEN, Platform.ANDROID)
    second = await service.register(ALICE, TOKEN, Platform.ANDROID)

    assert len(registry.by_token) == 1
    assert second.id == first.id
    assert second.updated_at >= first.updated_at


async def test_a_token_registered_by_another_user_is_reassigned(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 2: canvi d'usuari al mateix dispositiu
    await service.register(ALICE, TOKEN, Platform.IOS)
    await service.register(BOB, TOKEN, Platform.IOS)

    assert await registry.tokens_of(ALICE) == []
    assert await registry.tokens_of(BOB) == [TOKEN]
    assert len(registry.by_token) == 1


async def test_register_rejects_an_invalid_token_without_storing_it(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 1: validació de domini
    with pytest.raises(ValidationError) as error:
        await service.register(ALICE, "   ", Platform.ANDROID)

    assert error.value.code == VALIDATION_ERROR
    assert registry.by_token == {}


async def test_register_rejects_an_unknown_platform(service: DeviceService) -> None:
    # TG-73 criteri 1
    with pytest.raises(ValidationError) as error:
        await service.register(ALICE, TOKEN, "windows")

    assert error.value.code == VALIDATION_ERROR


async def test_unregister_removes_the_token_of_the_user(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 4
    await service.register(ALICE, TOKEN, Platform.ANDROID)

    await service.unregister(ALICE, TOKEN)

    assert registry.by_token == {}


async def test_unregister_is_idempotent(service: DeviceService) -> None:
    # TG-73 criteri 4: token desconegut -> sense error
    await service.unregister(ALICE, "never-registered")
    await service.unregister(ALICE, "never-registered")


async def test_unregister_does_not_remove_the_token_of_another_user(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 4: només s'esborra el token propi
    await service.register(BOB, TOKEN, Platform.ANDROID)

    await service.unregister(ALICE, TOKEN)

    assert await registry.tokens_of(BOB) == [TOKEN]


async def test_unregister_quietly_by_google_sub_removes_the_token(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 4: baixa en el logout, identificant l'usuari pel google_sub
    registry.user_subs[ALICE] = "sub-alice"
    await service.register(ALICE, TOKEN, Platform.ANDROID)

    await service.unregister_quietly_by_google_sub("sub-alice", f"  {TOKEN} ")

    assert registry.by_token == {}


async def test_unregister_quietly_by_google_sub_keeps_the_token_of_another_user(
    service: DeviceService, registry: InMemoryDeviceRegistry
) -> None:
    # TG-73 criteri 4: només s'esborra el token del propietari
    registry.user_subs[ALICE] = "sub-alice"
    registry.user_subs[BOB] = "sub-bob"
    await service.register(BOB, TOKEN, Platform.ANDROID)

    await service.unregister_quietly_by_google_sub("sub-alice", TOKEN)

    assert await registry.tokens_of(BOB) == [TOKEN]


async def test_unregister_quietly_by_google_sub_ignores_an_unknown_token(
    service: DeviceService,
) -> None:
    await service.unregister_quietly_by_google_sub("sub-alice", "never-registered")


async def test_unregister_quietly_by_google_sub_tolerates_a_failing_registry(
    service: DeviceService,
    registry: InMemoryDeviceRegistry,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-73 criteri 10: si la baixa falla, el logout no falla (204)
    registry.fail = True

    with caplog.at_level(logging.WARNING):
        await service.unregister_quietly_by_google_sub("sub-alice", TOKEN)  # no raise

    # Criteri 9: mai el token complet als logs. Aquí tampoc cap fragment: el token ve
    # de la petició (SonarCloud S5145, injecció de log) i la classe de l'error basta.
    assert TOKEN not in caplog.text
    assert TOKEN[-6:] not in caplog.text
    assert "ExternalServiceError" in caplog.text
