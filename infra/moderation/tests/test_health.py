"""TG-101: /health and readiness."""

import pytest

from tests.fakes import WAIT_SECONDS, Gate, Service, assert_problem, wait_until_loaded


def _gate(service: Service, stage: str) -> Gate:
    return {
        "text_loading": service.text_loading,
        "image_loading": service.image_loading,
        "text_warm_up": service.text.gate,
    }[stage]


@pytest.mark.parametrize("stage", ["text_loading", "image_loading", "text_warm_up"])
def test_tg101_health_is_503_until_models_loaded_and_text_warmed(
    service: Service, stage: str
) -> None:
    gate = _gate(service, stage)
    gate.close()

    with service.running() as client:
        while_loading = client.get("/health")
        assert while_loading.status_code == 503
        assert while_loading.json() == {"status": "loading"}
        assert gate.reached.wait(WAIT_SECONDS)

        gate.open()
        loaded = wait_until_loaded(client)

        assert loaded.status_code == 200
        assert loaded.json() == {"status": "ok"}
        assert len(service.text.calls) == 1  # the warm-up request


@pytest.mark.parametrize("stage", ["text_loading", "image_loading", "text_warm_up"])
@pytest.mark.parametrize("endpoint", ["text", "image"])
def test_tg101_evaluating_before_ready_is_503(
    service: Service, stage: str, endpoint: str
) -> None:
    _gate(service, stage).close()

    with service.running() as client:
        if endpoint == "text":
            response = client.post("/evaluate/text", json={"text": "hola"})
        else:
            response = client.post("/evaluate/image", content=b"image")

        assert_problem(response, 503, "MODEL_NOT_READY")
        assert service.image.calls == []
        assert "hola" not in service.text.calls
