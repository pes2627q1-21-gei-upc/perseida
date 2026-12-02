"""TG-101: the text classifier is closed when the app shuts down."""

from tests.fakes import Service


def test_tg101_text_classifier_is_closed_at_shutdown_only(service: Service) -> None:
    with service.ready() as client:
        client.post("/evaluate/text", json={"text": "hola"})
        assert service.text.closes == 0

    assert service.text.closes == 1
