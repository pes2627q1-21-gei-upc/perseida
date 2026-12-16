---
titol: "TG-666: un test de recordatoris de TG-75 fallava només a Stryker per les subscripcions de la fitxa"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-666", "TG-75"]
font: "CI de la PR #218 (job frontend, execució 47161140701) i commit fa89d10a (04/12/2026)"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::opens the sheet when a failed revalidation is followed by the lists refreshing with the event"
commit: "fa89d10a"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, recordatoris, mocks, stryker]
---

# TG-666: un test de recordatoris de TG-75 fallava només a Stryker per les subscripcions de la fitxa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la CI de la PR #218, Jest passava (3.501 tests), però Stryker s'aturava a l'execució inicial: el test de TG-75 `opens the sheet when a failed revalidation is followed by the lists refreshing with the event` trobava un `alert` amb «Alguna cosa ha anat malament. Torna-ho a provar.».

## Causa

És el mateix cas que [[2026-12-03-tg-666-test-de-recordatoris-sense-subscripcions]], però en tres API simulades pròpies d'altres tests del mateix fitxer, que `e9fec738` no tocava. Responien 503, o llançaven una excepció, a `/api/me/subscriptions`, que la fitxa carrega des de TG-666. Com que el 503 és transitori, la consulta es reintenta una vegada i l'avís de subscripcions arriba al cap d'una estona. Per això amb Jest el test acabava abans i passava, i dins Stryker, que va més lent, no. Amb una espera de 3 s abans de l'última asserció falla sempre.

## Correcció

Commit `fa89d10a`: les tres API simulades responen `[]` a `/api/me/subscriptions`. No canvia cap asserció ni el comportament de TG-75.

## Test de regressió

`frontend/src/features/events/components/MapScreen.reminder.test.tsx`: `opens the sheet when a failed revalidation is followed by the lists refreshing with the event`.

## Lliçó

Cap de nova. Quan un component afegeix una consulta, cal revisar totes les API simulades dels tests que el munten, no només la compartida.
