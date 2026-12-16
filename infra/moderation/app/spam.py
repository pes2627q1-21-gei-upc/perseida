"""Spam rules, PROVISIONAL (TG-101).

Port of the rules tried in the model spike: their quality is not validated.
"""

import re

_STRONG = (
    r"t\.me/",
    r"bit\.ly/",
    r"tinyurl\.",
    r"https?://\S+\.(xyz|top|biz|shop|click)\b",
    r"\S+\.(xyz|top|biz|shop|click)\b",
)
_SIGNALS = {
    "contacto": (
        r"whats?app|telegram|\bdm me\b|escr[ií]beme|escriu-me|env[ií]a'?m|message me"
        r"|truca|ll[aá]mame|\+?\d{2}[ ]?\d{9}|\b[679]\d{2}[ ]?\d{3}[ ]?\d{3}\b"
    ),
    "enlace": (
        r"https?://|www\.|enlace|enlla[cç]|\blink\b|visit[ae]|pincha|click|cl[ií]ca"
    ),
    "dinero": (
        r"gana\b|ganar|guanya\b|earn|make money|diners|dinero|rich|rico|profits?"
        r"|ahorros|estalvis|invierte|inverteix|invest|pr[eé]stamo|pr[eé]stec"
        r"|cr[eé]dit|loan|€|\$|euros"
    ),
    "gancho": (
        r"gratis|free\b|descuento|descompte|% off|oferta|deal|barat|cheap|limitad"
        r"|limitades|limited|exclusiv|felicidades|felicitats|congratulations"
        r"|has ganado|you've|you won|seleccionat|seleccionad|selected|claim|reclam"
    ),
    "producto": (
        r"seguidores|seguidors|followers|likes|rese[ñn]as|reviews|iphone|cripto"
        r"|crypto|coin|r[eé]plica|meds|trading|apuestas|gift card"
    ),
    "credenciales": (
        r"contrase[ñn]a|contrasenya|password|datos bancarios|dades banc[aà]ries"
        r"|bank details|pay the fee"
    ),
}


def is_spam(text: str) -> bool:
    text = text.lower()
    if any(re.search(pattern, text) for pattern in _STRONG):
        return True
    hits = {name for name, pattern in _SIGNALS.items() if re.search(pattern, text)}
    # Redundant with the final count, but kept as in the spike.
    if "credenciales" in hits and hits & {"enlace", "gancho", "contacto"}:
        return True
    return len(hits) >= 2
