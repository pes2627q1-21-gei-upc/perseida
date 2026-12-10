---
titol: "TG-62: el rebase de l'stack va donar conflictes d'afegits al final de fitxer i CRLF"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Rebase de l'stack de PR (10/12/2026)"
fase: prova-manual
capa: backend, frontend
regressio: "pnpm lint i pnpm typecheck després de cada rebase"
commit: "2cdbe0f4f"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: el rebase de l'stack va donar conflictes d'afegits al final de fitxer i CRLF

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En refer l'stack de 6 PR, diversos fitxers donaven conflicte perquè dues PR havien afegit contingut al final del mateix fitxer, i els finals de línia CRLF feien el diff il·legible. Després del rebase, `followKeys.counts` i el nom d'usuari com a botó es van trencar.

## Causa

Dues branques afegien blocs al final d'un mateix fitxer (locales, mocks, tests) i el rebase no sabia ordenar-los; el CRLF de Windows hi sumava soroll.

## Correcció

Resolució assistida conflicte a conflicte (es conserven els dos afegits), i fix després del rebase (`2cdbe0f4f`).

## Test de regressió

pnpm lint i pnpm typecheck després de cada rebase

## Lliçó

Després de cada rebase d'un stack s'executa `pnpm lint` i `pnpm typecheck` abans de continuar. Vegeu [[2026-11-30-tg-73-crlf-a-quinze-fitxers]] i [[2026-12-01-tg-668-rebase-trenca-tests-per-la-paginacio]].
