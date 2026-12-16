---
titol: "TG-62: un refactor que canviava comportament i el test venia després"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Revisió de la PR #289 (10/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/follows/hooks/useFollowState.test.tsx (dos tocs al mateix tick)"
commit: "a7f0b22c5"
llico: skill
etiquetes: [error-testing]
---

# TG-62: un refactor que canviava comportament i el test venia després

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El commit `refactor(follows)` a7f0b22c5 feia que `onMutate` apliqués l'optimista abans de cap `await`, és a dir, canviava comportament, i el test no el cobria en aquell commit.

## Causa

S'etiquetava com a `refactor` un canvi observable i el test es va escriure més tard, contra el TDD estricte (ADR-0028).

## Correcció

No es reescriu l'historial: queda documentat aquí. El comportament està cobert pel test de dos tocs al mateix tick ([[2026-12-09-tg-62-segon-toc-al-mateix-tick-envia-dues-peticions]]).

## Test de regressió

frontend/src/features/follows/hooks/useFollowState.test.tsx (dos tocs al mateix tick)

## Lliçó

Si el comportament observable canvia, el commit és `fix:` o `feat:` i el test en vermell va abans en un `test:`. `refactor:` només per a canvis sense efecte visible per als tests.
