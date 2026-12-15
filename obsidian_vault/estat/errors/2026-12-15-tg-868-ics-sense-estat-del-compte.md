---
titol: "TG-868: l'.ics de la sortida no comprovava l'estat del compte"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-868", "TG-923"]
font: "Review de xavipascual a la PR #331"
fase: review
capa: backend
regressio: "backend/tests/unit/infrastructure/outings/test_outing_calendar_router.py::test_tg868_an_unusable_account_cannot_download_it"
commit: "c89d50da"
llico: cap
etiquetes: [error-testing]
---

# L'`.ics` de la sortida es podia baixar amb un compte suspès o esborrat

## Símptoma

Un compte suspès, bandejat o esborrat amb l'access token encara vàlid podia baixar `GET /api/outings/{outing_id}/calendar.ics`, mentre que el detall de la mateixa sortida li responia 403.

## Causa

La sessió només valida el token, no l'estat del compte: cada endpoint ho comprova cridant `users.get_profile`. L'endpoint nou no el cridava, i els tests només cobrien la sessió absent i la sortida inexistent.

## Correcció

L'endpoint crida `get_profile` com el detall i respon 403 (`ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED`).

## Test de regressió

`test_tg868_an_unusable_account_cannot_download_it` (`test_outing_calendar_router.py`), amb els tres casos: suspès, bandejat i esborrat.

## Lliçó

Un endpoint nou amb sessió ha de fer les mateixes comprovacions que el detall del mateix recurs, i provar-les amb un token encara vàlid. Cas aïllat: no es canvia cap skill; si es repeteix, la lliçó passa a ser obligatòria ([[retroalimentacio-de-testing]]).
