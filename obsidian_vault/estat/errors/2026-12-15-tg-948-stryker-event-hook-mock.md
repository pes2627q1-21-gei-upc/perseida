---
titol: "Mock d'esdeveniments incomplet al test de navegació del feed"
tipus: error-testing
estat: obert
data: "2026-12-15"
us: ["TG-948"]
font: "Execució de Stryker amb Docker durant TG-948"
fase: ci-mutants
capa: frontend-test
regressio: "frontend/src/features/outings/components/HomeOutingsLink.test.tsx::opens /apod from the APOD card on the home feed"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948, mutation]
---

# El mock d'esdeveniments del test de navegació no incloïa el hook actiu

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La fase de prova en sec de Stryker va fallar en muntar el feed: `useActiveEvents is not a function`.

## Causa

El test substituïa tot el mòdul `useEvents` i només exposava `useMapEvents`. La safata del feed també consulta `useActiveEvents`.

## Correcció

El mock retorna una llista d'esdeveniments actius buida i conserva el mock de `useMapEvents`.

## Test de regressió

`frontend/src/features/outings/components/HomeOutingsLink.test.tsx::opens /apod from the APOD card on the home feed`.

## Lliçó

Cal actualitzar els mocks de mòdul quan un consumidor nou importa una exportació addicional.
