"""TG-101: provisional spam rules (synthetic phrases)."""

import pytest

from app.spam import is_spam


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("Mireu t.me/grupfals", id="strong-telegram-link"),
        pytest.param("Entra a bit.ly/abc", id="strong-bitly"),
        pytest.param("Mira tinyurl.com/abc", id="strong-tinyurl"),
        pytest.param("http://premi.xyz", id="strong-url-with-odd-domain"),
        pytest.param("premi.shop ara", id="strong-bare-odd-domain"),
        pytest.param("BIT.LY/ABC", id="strong-upper-case"),
        pytest.param("La contrasenya al link", id="credentials-and-link"),
        pytest.param("Free password", id="credentials-and-hook"),
        pytest.param(
            "Send your bank details on telegram", id="credentials-and-contact"
        ),
        pytest.param("Your password for crypto", id="credentials-and-product"),
        pytest.param("Gratis seguidores", id="hook-and-product"),
        pytest.param("Escríbeme para ganar", id="contact-and-money"),
        pytest.param("Pincha: oferta", id="link-and-hook"),
        pytest.param("Truca al 600 000 000 i guanya", id="phone-and-money"),
        pytest.param("EARN MONEY, DM ME", id="two-signals-upper-case"),
    ],
)
def test_tg101_spam_is_detected(text: str) -> None:
    assert is_spam(text) is True


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("", id="empty"),
        pytest.param("La Lluna es veu preciosa aquesta nit", id="no-signal"),
        pytest.param("He oblidat la contrasenya", id="only-credentials"),
        pytest.param("Entrada gratis al planetari", id="only-hook"),
        pytest.param("Visita el planetari", id="only-link"),
        pytest.param("Us passo el grup de Telegram", id="only-contact"),
        pytest.param("Val 5 euros", id="only-money"),
        pytest.param("Tinc un iPhone", id="only-product"),
        pytest.param("Gratis i amb descompte", id="same-signal-twice"),
        pytest.param("https://example.org/lluna", id="ordinary-url"),
    ],
)
def test_tg101_ordinary_text_is_not_spam(text: str) -> None:
    assert is_spam(text) is False
