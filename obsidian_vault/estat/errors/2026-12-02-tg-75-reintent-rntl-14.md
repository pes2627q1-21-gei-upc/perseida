---
titol: "TG-75 (tasca #776): el test del reintent no esperava la interacció de RNTL 14"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "CI de la PR #209 (run 46942572042); TG-75, tasca #776; verificació local"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::keeps the event pending while the events fail to load, and opens it when a retry succeeds"
commit: "5b19562e"
llico: skill
etiquetes: [error-testing, rntl, ci]
---

# TG-75 (tasca #776): el test del reintent no esperava la interacció de RNTL 14

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El job `frontend` de la PR #209 va fallar a Jest. El test que cobreix la càrrega fallida seguida d'un reintent no trobava el botó «Tanca la fitxa» després del reintent.

## Causa

`fireEvent.press` és asíncron a RNTL 14, però el test no n'esperava el resultat. Així, la comprovació podia executar-se mentre la interacció i l'actualització de la pantalla encara estaven pendents. A més, el mock genèric retornava esdeveniments també a `/api/events/{id}/posts`; localment això feia que `EventPosts` intentés llegir `post.author` d'un esdeveniment.

## Correcció

El test ara espera les quatre interaccions `fireEvent.press`. Els mocks de la pantalla responen a les peticions de publicacions amb una pàgina buida vàlida (`items` i `next_cursor`).

## Test de regressió

`MapScreen.reminder.test.tsx` conserva el cas de reintent; els 10 tests del fitxer passen localment.

## Lliçó

La causa RNTL 14 s'havia repetit a TG-73 i TG-74. La skill `testing-tdd` ara obliga a esperar `render`, `fireEvent` i `act` i a declarar els tests asíncrons.
