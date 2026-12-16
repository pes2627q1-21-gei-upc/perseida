---
titol: "TG-740: els tests dels frames del xat esperaven el missatge sencer de model_dump"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-740"]
font: "Branca feature/TG-740-ocultar-backend, commit 25633af3 (03/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/chat/test_chat_service.py::test_tg459_published_envelope_carries_the_origin_of_the_connection"
commit: "25633af3"
llico: cap
etiquetes: [error-testing, xat, websocket, moderacio]
---

# TG-740: els tests dels frames del xat esperaven el missatge sencer de model_dump

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Cinc tests unitaris del xat (`test_chat_service.py`, `test_chat_service_outing.py`, `test_chat_ws_handler.py`) fallaven perquè l'esperat tenia `hidden: false` i el frame publicat no.

## Causa

Decisió de TG-740: els frames del WebSocket no porten `hidden`, perquè un missatge en directe mai no està ocultat i ocultar no és en temps real. Els tests construïen l'esperat amb `message.model_dump(exclude={"client_message_id"})`, que ara inclou el camp nou.

## Correcció

Commit `25633af3`: l'esperat exclou també `hidden`, igual que el codi. Un test d'integració de TG-668 que compara el conjunt de camps del missatge REST ara hi inclou `hidden`.

## Test de regressió

Els cinc tests, amb l'esperat nou.

## Lliçó

Cap: és la conseqüència prevista d'afegir un camp al domini. Un esperat calculat amb el codi sota prova canvia amb ell.
