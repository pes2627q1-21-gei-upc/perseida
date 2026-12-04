---
titol: "TG-666: l'error de l'estrella de la fila i el de la fitxa anaven per separat i quedaven desfasats"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-666"]
font: "Review d'AlexGa03 a la PR #218 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/EventsScreen.test.tsx::clears the error of the row when the summary follows the event"
commit: "3d06dbd8"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, estat]
---

# TG-666: l'error de l'estrella de la fila i el de la fitxa anaven per separat i quedaven desfasats

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A l'Agenda, si seguir un esdeveniment fallava des de la fila i després funcionava des de la fitxa, la fila continuava mostrant l'error amb l'estrella plena (i a l'inrevés). Contradeia [[frontend]], que diu que un nou intent esborra l'error.

## Causa

Hi havia dos estats d'error independents: `rowErrors` a `EventsScreen` i `failure` a `useFollow` (`EventSheet`). Abans de la PR l'estrella només era a la fila. En posar-la també a la fitxa, cada lloc guardava el seu error i cap no s'assabentava dels intents de l'altre.

## Correcció

Commit `3d06dbd8`: `useSubscriptionErrors` llegeix de la cache de mutacions de TanStack Query (`useMutationState`) l'últim intent de cada esdeveniment, i la fila i la fitxa en mostren el mateix error. Es treuen els dos estats propis i, com que `mutate` ja no rebutja la promesa, el `.catch` no cal.

## Test de regressió

`frontend/src/features/events/components/EventsScreen.test.tsx`: `clears the error of the row when the summary follows the event` i `shows the error of the summary in the row too, and a new try in the row clears both`.

## Lliçó

Cap de moment. Si es repeteix, caldrà afegir a `frontend-crida-api` que l'error d'una mutació que es fa des de diversos llocs es llegeix de la cache de mutacions i no es guarda en un estat local de cada component.
