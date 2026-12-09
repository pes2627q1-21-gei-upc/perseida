---
titol: "TG-62: un espia de setTimeout sense restaurar fa fallar la prova en sec de Stryker"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Execució local de Stryker (10/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/follows/components/FollowButton.test.tsx::starts the countdown only when a follow is celebrated"
commit: "(commit test(follows) de la PR 4a)"
llico: skill
etiquetes: [error-testing]
---

# TG-62: un espia de setTimeout sense restaurar fa fallar la prova en sec de Stryker

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm jest` passava, però la prova en sec de Stryker fallava amb «setTimeout is not defined».

## Causa

El test espiava `globalThis.setTimeout` i `clearTimeout` i no els restaurava: el runner de Stryker reutilitza el procés i els tests següents veien els espies.

## Correcció

`mockRestore()` dels dos espies abans de l'`expect` final.

## Test de regressió

frontend/src/features/follows/components/FollowButton.test.tsx::starts the countdown only when a follow is celebrated

## Lliçó

Els espies sobre globals (`setTimeout`, `Date`) es restauren dins del mateix test o a un `afterEach`; i `await act(async () => view.unmount())` per comprovar neteges d'efectes.
