---
titol: "Stryker no trobava pnpm al contenidor Docker"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-948"]
font: "Execució de pnpm test:mutation en Docker durant TG-948"
fase: ci-mutants
capa: frontend-test
regressio: "infra/frontend-test Docker invocation: expose Corepack's pnpm shim before running the Stryker wrapper"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948, mutation]
---

# Stryker no trobava pnpm al contenidor Docker

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `corregit`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm test:mutation` va començar a executar el script, però Stryker va fallar immediatament amb `spawnSync pnpm ENOENT`.

## Causa

El contenidor de Node podia invocar `pnpm` mitjançant `corepack pnpm`, però Corepack no havia creat l'executable `pnpm` que el script de Stryker crida directament.

## Correcció

Executar `corepack enable` al contenidor abans de `pnpm test:mutation`.

## Test de regressió

Repetir `pnpm test:mutation --base-branch origin/develop` dins el contenidor amb `corepack enable` habilitat.

## Lliçó

Cas d'arrencada del contenidor aïllat; no cal ampliar cap skill ni convenció del repositori.
