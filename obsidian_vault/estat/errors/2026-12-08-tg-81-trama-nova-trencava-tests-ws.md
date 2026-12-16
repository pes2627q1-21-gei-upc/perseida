---
titol: "La trama nova moderation.status trencava 15 tests WebSocket antics"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-81"]
font: "TG-81 (#712); branca feature/TG-81-moderation-api, validació del verd del cicle C"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/chat/test_moderation_status_ws.py (test_tg81_status_the_author_hears_the_verdict_and_the_other_does_not)"
commit: "6092c732"
llico: cap
etiquetes: [error-testing, moderacio, websocket]
---

# La trama nova `moderation.status` trencava 15 tests WebSocket antics

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar el verd del cicle C, van fallar 15 tests WebSocket que abans passaven:

- 7 de `test_chat_ws.py`;
- 4 de `test_chat_outing_ws.py`;
- 2 de `test_direct_ws.py`;
- 2 de `test_direct_multi_instance.py`.

Esperaven una trama concreta i en rebien una altra.

## Causa

Amb el verd, l'autora rep una trama `moderation.status` pel canal `direct-user` després de cada veredicte del worker. Aquests tests llegeixen les trames en un ordre exacte (`receive_json`, `assert_alive`), i la trama nova, que arriba per un altre canal i sense ordre fix, s'hi colava. El codi era correcte; els tests suposaven que ningú més escrivia a aquell socket.

## Correcció

Un sol filtre, `_hide_verdicts`, a `Harness.connect` (`backend/tests/integration/chat/test_chat_ws.py`): els sockets del harness descarten la trama `moderation.status`, perquè aquests tests no en parlen. La persona responsable va aprovar aquesta opció. La trama es comprova en un test d'extrem a extrem propi.

## Test de regressió

`backend/tests/integration/chat/test_moderation_status_ws.py::test_tg81_status_the_author_hears_the_verdict_and_the_other_does_not`.

## Lliçó

Cap canvi de skill. En afegir una trama al canal `direct-user`, cal revisar abans els tests WebSocket que llegeixen amb `receive_json` o `assert_alive` en ordre exacte, i preveure-ho al pla.
