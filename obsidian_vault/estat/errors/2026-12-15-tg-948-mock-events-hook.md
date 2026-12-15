---
titol: "Mock d'esdeveniments incorrecte al test del feed"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-948"]
font: "Execució de Jest amb Docker durant TG-948"
fase: roig-inesperat
capa: frontend-test
regressio: "frontend/src/features/posts/components/HomeFeedScreen.test.tsx::navigates to the linked event, toggles like, and opens comments and compose modals"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948]
---

# El mock d'esdeveniments incomplet trencava el modal de publicació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `corregit`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En executar els tests de `HomeFeedScreen`, el flux que obre el modal de nova publicació fallava amb `upcoming.filter is not a function`.

## Causa

En afegir la consulta d'esdeveniments actius per a la safata, es va retirar el mock de `useMapEvents`. El modal de publicació també depèn d'aquest hook, i el mock HTTP del test no retornava l'estructura completa d'esdeveniments per a aquesta consulta.

## Correcció

Es conserva la implementació real de `useActiveEvents` per provar la càrrega de stories i es torna a simular només `useMapEvents`, que el modal necessita.

## Test de regressió

`frontend/src/features/posts/components/HomeFeedScreen.test.tsx::navigates to the linked event, toggles like, and opens comments and compose modals`.

## Lliçó

Cas aïllat de cobertura de dobles de prova: no cal ampliar cap skill ni convenció.
