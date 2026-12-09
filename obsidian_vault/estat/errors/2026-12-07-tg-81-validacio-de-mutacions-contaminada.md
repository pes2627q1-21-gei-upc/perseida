---
titol: "Una validació de mutacions va sortir contaminada per una suite que encara corria"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, validació del vermell del cicle D"
fase: prova-manual
capa: backend
regressio: "cap (procés de validació, no codi)"
commit: "4068a3da"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Una validació de mutacions va sortir contaminada per una suite que encara corria

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar el verd mínim, la suite completa va donar 1 fallada i algunes mutacions van sortir com a `error` en lloc de `failed`.

## Causa

Les mutacions canviaven `app/` al mateix worktree mentre la suite completa encara corria en segon pla; a més, una altra validació feia servir la mateixa BD alhora.

## Correcció

Es van descartar els resultats i es va repetir tot en un worktree nou, esperant que acabés cada pas.

## Test de regressió

No n'hi ha: és un pas del procés.

## Lliçó

Cap canvi de skill: no s'apliquen mutacions a un worktree on encara corre una suite, i no es comparteix la BD entre validacions simultànies. Relacionat amb [[2026-12-07-tg-81-mutant-del-worker-deixa-un-pytest-orfe]] (validacions a mà en segon pla).
