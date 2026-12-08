---
titol: "TG-361 · Jest recull els specs de Playwright i falla"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Jest complet amb cobertura sobre la branca frontend-e2e"
fase: roig-inesperat
capa: frontend
regressio: "frontend/jest.config.test.js::leaves the Playwright specs to Playwright"
commit: "22fe1948 (test), 266cf598 (fix)"
llico: cap
etiquetes: [error-testing, e2e, jest]
---

# Jest recull els specs de Playwright i falla

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm exec jest` donava dues suites fallides sense cap test fallit: «Playwright Test needs to be invoked via 'pnpm exec playwright test' and excluded from Jest test runs» (`e2e/admin/access.spec.ts` i `users.spec.ts`). A la CI de Linux el job de Jest hauria fallat igual.

## Causa

Els specs de Playwright viuen sota `frontend/e2e/admin/` i Jest els troba pel patró per defecte. `jest.config.js` no els exclou.

## Correcció

`testPathIgnorePatterns` exclou `e2e/` amb un patró que serveix per a `/` i `\`.

## Test de regressió

`jest.config.test.js` comprova que els camins de `e2e/` s'ignoren i que els de `src/` no, amb separadors POSIX i Windows. Vermell amb la configuració anterior, verd amb la nova.

## Lliçó

Cap canvi, perquè és un cas aïllat: el defecte és una configuració d'una sola vegada (`testPathIgnorePatterns` de Jest) i ja el cobreix el test de `jest.config.test.js`; no hi ha cap patró general de skill ni de convenció que extreure'n. Nota: `scripts/run-stryker-diff.test.mjs` també falla amb Jest **només a Windows** (el patró `<rootDir>/scripts/` no casa amb rutes amb `\`). Ja passava a `develop`, no és de TG-361 i la CI de Linux no el veu; no s'ha tocat.
