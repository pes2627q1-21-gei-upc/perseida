"""TG-101: the text classifier is closed when the app shuts down."""

import asyncio

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import Service, wait_until_loaded


def test_tg101_text_classifier_is_closed_at_shutdown_only(service: Service) -> None:
    with service.ready() as client:
        client.post("/evaluate/text", json={"text": "hola"})
        assert service.text.closes == 0

    assert service.text.closes == 1


@pytest.mark.parametrize("error", [RuntimeError, asyncio.CancelledError])
def test_tg101_text_classifier_is_closed_when_the_lifespan_exits_with_an_error(
    service: Service, error: type[BaseException]
) -> None:
    app = create_app(text_provider=service.load_text, image_provider=service.load_image)

    # ``TestClient`` as a context manager never throws into the lifespan, so it is
    # entered by hand.
    async def exit_with_error() -> None:
        async with app.router.lifespan_context(app):
            assert wait_until_loaded(TestClient(app)).status_code == 200
            assert service.text.closes == 0
            raise error

    with pytest.raises(error):
        asyncio.run(exit_with_error())

    assert service.text.closes == 1
