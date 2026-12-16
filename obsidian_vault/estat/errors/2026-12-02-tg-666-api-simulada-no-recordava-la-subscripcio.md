---
titol: "TG-666: el test de seguir des de la fitxa fallava perquè l'API simulada no recordava la subscripció"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-666"]
font: "Commit 2c732ebd de feature/TG-666-subscripcio-des-del-mapa; review d'AlexGa03 a la PR #218 (02/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx::follows the event when the star is pressed"
commit: "2c732ebd"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, mocks]
---

# TG-666: el test de seguir des de la fitxa fallava perquè l'API simulada no recordava la subscripció

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test `follows the event when the star is pressed` de `EventSheet.subscription.test.tsx`, que havia de fallar perquè la fitxa no tenia estrella, va continuar fallant amb l'estrella ja implementada: després de prémer-la, l'estrella tornava a quedar desmarcada.

## Causa

Suposició errònia sobre el mock. `useToggleSubscription` marca l'estrella de seguida (optimista) i, en acabar, torna a demanar `GET /api/me/subscriptions`. L'API simulada responia sempre `[]`, de manera que la nova consulta desfeia el canvi. Una API real hauria retornat l'esdeveniment seguit.

## Correcció

Commit `2c732ebd` (`fix(test)`), abans del `feat:`: l'API simulada recorda l'esdeveniment seguit després del `PUT`, com fa l'API.

## Test de regressió

`frontend/src/features/events/components/EventSheet.subscription.test.tsx`: `follows the event when the star is pressed`.

## Lliçó

Cap: el patró ja era als tests de l'Agenda (`EventsScreen.test.tsx`). Quan una mutació torna a demanar una consulta, l'API simulada ha de respondre l'estat nou, no un valor fix.
