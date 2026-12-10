---
titol: "Els tests WebSocket dels directes no trobaven la fixture del worker controlat"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, verd mínim del cicle B"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/direct_chat/test_direct_ws.py"
commit: "44b96d08"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Els tests WebSocket dels directes no trobaven la fixture del worker controlat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El primer verd complet del cicle B va fallar a `test_direct_ws.py` amb `fixture 'stepped' not found`.

## Causa

Els mòduls dels directes importen `harness` de `tests/integration/chat/test_chat_ws.py`, que demanava la fixture `stepped` (worker pas a pas). Els directes necessiten el worker real del lifespan, perquè l'outbox espera l'aprovació.

## Correcció

`stepped` és autouse només als mòduls que la importen, i `harness` la fa servir només si hi és.

## Test de regressió

La suite completa, inclosos `test_direct_ws`, `test_direct_typing_rate` i `test_direct_multi_instance`.

## Lliçó

Cap: una fixture compartida entre mòduls ha de funcionar sense les fixtures d'un sol mòdul. Primer cas.
