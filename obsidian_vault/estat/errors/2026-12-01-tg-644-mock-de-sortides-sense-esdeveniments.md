---
titol: "TG-644: el mock de la llista de sortides responia una pàgina també a /api/events"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-644"]
font: "Jest dels fitxers afectats després d'implementar el frontend (subagent frontend), 01/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/OutingsScreen.test.tsx (helper answerWith)"
commit: "4388424c"
llico: cap
etiquetes: [error-testing]
---

# TG-644: el mock de la llista de sortides responia una pàgina també a /api/events

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el codi nou de la paginació, 12 tests d'`OutingsScreen.test.tsx` continuaven en vermell i petaven amb `TypeError: active.map is not a function` (`classifyEvents.ts:53`). Els del TDD ja havien de passar a verd.

## Causa

El `beforeEach` feia que `fetch` retornés `outingPage(...)` per a totes les rutes. Les files amb `event_id` fan que `useEventTitle` cridi `/api/events`, que esperava una llista i rebia l'objecte `{outings, next_cursor}`. Abans de la paginació les respostes eren llistes, i aquell mock genèric no petava.

## Correcció

El mock respon `/api/events*` amb una llista buida i la resta amb la pàgina (helper `answerWith`). No es va fer el codi de producció tolerant: hauria afegit codi defensiu només per un mock incorrecte.

## Test de regressió

`frontend/src/features/outings/components/OutingsScreen.test.tsx`: els 19 tests, entre ells els 5 de «pagination (TG-644)».

## Lliçó

Cap canvi de skill ni de convenció: és un cas aïllat. Un mock genèric de `fetch` es trenca quan canvia la forma d'una resposta d'una altra ruta, però ja es veu en passar els tests de la mateixa pantalla.
