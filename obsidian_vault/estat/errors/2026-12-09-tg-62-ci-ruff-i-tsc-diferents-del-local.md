---
titol: "TG-62: la CI de la PR 2 fallava a ruff i a tsc i en local passava"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-62"]
font: "CI de la PR #288 (09/12/2026)"
fase: ci-mutants
capa: backend, frontend
regressio: "CI: `uv run ruff check .` i `pnpm typecheck`"
commit: "01d1e5512"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: la CI de la PR 2 fallava a ruff i a tsc i en local passava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`ruff` (I001, ordre d'imports) a dos tests de rutes i `tsc` (TS2739) al mock `__mocks__/profile.ts`, només a la CI.

## Causa

El mock del perfil públic no tenia els camps nous (`followers_count`, `following_count`, `is_following`) en regenerar `schema.d.ts` a la PR 2, i els tests nous no havien passat `ruff --fix` des de la carpeta `backend`.

## Correcció

El mock es va actualitzar a la PR 2 (no a la 3) i es va passar `ruff check --fix` a `backend/`.

## Test de regressió

CI: `uv run ruff check .` i `pnpm typecheck`

## Lliçó

Quan es regenera `schema.d.ts`, `pnpm typecheck` i els mocks tipats s'actualitzen a la mateixa PR. Abans d'obrir una PR de backend: `uv run ruff check . && ruff format --check .` des de `backend/`, no només sobre els fitxers nous.
