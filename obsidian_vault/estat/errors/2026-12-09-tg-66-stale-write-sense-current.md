---
titol: "TG-66: un STALE_WRITE amb la versió actual no es passava a l'executor"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-66"]
font: "Review de la PR #240, 09/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/outbox.test.ts"
commit: "feature/TG-66-2b-outbox, vegeu l'historial de la capa"
llico: cap
etiquetes: [error-testing]
---

# TG-66: un STALE_WRITE amb la versió actual no es passava a l'executor

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En un 409 `STALE_WRITE` l'executor no rebia la versió actual del servidor i la cache es quedava amb la vella.

## Causa

`AppError` no portava el cos `current` de la resposta.

## Correcció

`AppError.current` porta la versió i s'envia a `executor.onStale`. Detall a [[frontend]].

## Test de regressió

`outbox.test.ts`: el bloc «with a 409 STALE_WRITE».

## Lliçó

Cap: és la primera vegada que passa.
