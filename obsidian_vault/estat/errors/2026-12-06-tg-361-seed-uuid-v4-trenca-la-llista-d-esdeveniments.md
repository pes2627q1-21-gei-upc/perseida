---
titol: "TG-361 · El seed E2E amb UUID v4 fa fallar GET /api/events amb 500"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Primer flux Maestro `events` contra l'API E2E; traça de l'API al contenidor"
fase: prova-manual
capa: backend
regressio: "backend/tests/unit/infrastructure/test_e2e_seed_guard.py::test_tg361_seed_ids_satisfy_the_api_uuid_v7_contract"
commit: "7d955d3d (test), 4576a00f (fix)"
llico: cap
etiquetes: [error-testing, e2e, seed]
---

# El seed E2E amb UUID v4 fa fallar GET /api/events amb 500

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El flux Maestro `events` arribava a l'Agenda i mostrava «Alguna cosa ha anat malament». `GET /api/events` tornava 500 contra l'API E2E.

## Causa

El seed inseria l'esdeveniment i la sala amb identificadors `00000000-0000-4000-8000-…` (UUID versió 4). `EventResponse` exigeix UUID versió 7 i `ValidationError: UUID version 7 expected` es convertia en un 500 en serialitzar la resposta. Cap prova anterior no llegia aquest endpoint amb les dades del seed.

## Correcció

Els dos identificadors del seed passen a la versió 7 (`00000000-0000-7000-8000-…`) i els tres fitxers de Maestro (`events.yaml`, `chat.yaml`, `check_chat_history.py`) usen el mateix identificador.

## Test de regressió

`test_tg361_seed_ids_satisfy_the_api_uuid_v7_contract` comprova que `EVENT_ID` i `ROOM_ID` són versió 7. El test es va veure fallar abans de la correcció. El flux Maestro `events` cobreix el camí complet.

## Lliçó

Cap canvi de skill ni de convenció: el fixture ha de complir el contracte de l'API, i ho garanteix ara el test. Els fluxos Maestro d'esdeveniments, que llegeixen l'endpoint amb les dades del seed, s'executen ara al workflow `e2e-mobile`.
