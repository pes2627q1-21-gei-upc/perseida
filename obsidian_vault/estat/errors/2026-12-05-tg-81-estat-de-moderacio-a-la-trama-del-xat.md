---
titol: "L'estat de moderació sortia a la trama publicada del xat"
tipus: error-testing
estat: corregit
data: "2026-12-05"
us: ["TG-81"]
font: "TG-81 (#707); branca feature/TG-81-moderation-domain"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/chat/test_chat_service.py"
commit: "a96c72ef"
llico: cap
etiquetes: [error-testing, moderacio]
---

# L'estat de moderació sortia a la trama publicada del xat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En afegir `moderation_status` als missatges va fallar un test de TG-654: l'estat sortia a la trama publicada.

## Causa

La trama es construeix amb `model_dump` del missatge, de manera que un camp nou del model hi surt sol. El pla no ho havia previst.

## Correcció

El camp es declara amb `exclude=True`; el mateix a les publicacions.

## Test de regressió

`backend/tests/unit/application/chat/test_chat_service.py`.

## Lliçó

En afegir un camp a un model de domini, busca abans on es fa `model_dump` (trames, sobres i `INSERT`). Cap canvi de skill de moment.
