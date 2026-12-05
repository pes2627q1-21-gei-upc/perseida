---
titol: "TG-666: sobrevivien mutants de l'estrella de la fitxa (altres esdeveniments seguits i error esborrat)"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-666"]
font: "Stryker sobre els fitxers de la PR #218; commit 1840f85d; review d'AlexGa03 a la PR #218 (02/12/2026)"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx::leaves the star unmarked when the user follows other events only"
commit: "1840f85d"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, mutation-testing]
---

# TG-666: sobrevivien mutants de l'estrella de la fitxa (altres esdeveniments seguits i error esborrat)

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Stryker va deixar mutants vius a `useFollow` (`EventSheet.tsx`): la comparació de l'id que decideix si l'estrella està marcada i l'esborrat de l'error en un nou intent.

## Causa

Els tests només seguien un esdeveniment o cap, així que no distingien «aquest esdeveniment» de «qualsevol esdeveniment seguit». A més, cap test premia l'estrella dues vegades després d'un error.

## Correcció

Commit `1840f85d` (`test:`): l'estrella queda desmarcada si l'usuari només segueix altres esdeveniments, i un nou intent esborra l'error de l'anterior.

## Test de regressió

`frontend/src/features/events/components/EventSheet.subscription.test.tsx`: `leaves the star unmarked when the user follows other events only` i `clears the error when the star is pressed again`.

## Lliçó

Cap: el mutation testing es va fer abans de la PR, com diu [[testing]]. El que faltava era registrar-ho aquí.
