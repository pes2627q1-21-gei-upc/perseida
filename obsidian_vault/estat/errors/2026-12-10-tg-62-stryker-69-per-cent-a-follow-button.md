---
titol: "TG-62: Stryker al 69 % a la PR 4a per mutants d'estil i d'animació"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "CI de la PR #291 (09/12/2026)"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/follows/components/FollowButton.test.tsx (compte enrere, anell fix, sessió, diàleg) i PublicProfileScreen.test.tsx (comptadors)"
commit: "ead73356f"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: Stryker al 69 % a la PR 4a per mutants d'estil i d'animació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`FollowButton.tsx` 64 % i el total 69,23 % (llindar 70): 32 mutants vius.

## Causa

Eren de dos tipus: comportament sense test (guard de l'efecte, cleanup del temporitzador, tancar el diàleg, comptadors parcials, `join` de l'etiqueta) i geometria o estils sense valor observable (òrbita, mides, gaps).

## Correcció

Tests per als de comportament i `// Stryker disable` justificat per als visuals i un guard defensiu equivalent. Local: 100 % (88 mutants).

## Test de regressió

frontend/src/features/follows/components/FollowButton.test.tsx (compte enrere, anell fix, sessió, diàleg) i PublicProfileScreen.test.tsx (comptadors)

## Lliçó

Els components visuals nous s'han de provar amb `run-stryker-diff.mjs` en local abans d'obrir la PR: els estils es marquen amb `// Stryker disable next-line` des del primer commit, no després de la CI.
