---
titol: "TG-66: una operació sense executor bloquejava la cua"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-66"]
font: "Review de la PR #240, 09/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/outbox.test.ts"
commit: "feature/TG-66-2b-outbox, 41f84c9c"
llico: cap
etiquetes: [error-testing]
---

# TG-66: una operació sense executor bloquejava la cua

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Una operació d'un `kind` sense executor registrat bloquejava tota la cua de la persona, sense cap avís.

## Causa

El motor feia `return false` i el buidatge s'aturava.

## Correcció

L'operació passa a `failed` amb `INTERNAL_ERROR` i la cua continua. Detall a [[frontend]].

## Test de regressió

`outbox.test.ts`: el cas d'un `kind` sense executor.

## Lliçó

Cap: és la primera vegada que passa.
