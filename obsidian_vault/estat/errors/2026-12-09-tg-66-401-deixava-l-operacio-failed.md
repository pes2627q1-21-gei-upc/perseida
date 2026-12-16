---
titol: "TG-66: un 401 deixava l'operació failed"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-66"]
font: "Review de la PR #240, 09/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/outbox.test.ts"
commit: "feature/TG-66-2b-outbox, f2b29441"
llico: cap
etiquetes: [error-testing]
---

# TG-66: un 401 deixava l'operació failed

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb l'access token caducat, una operació de la cua passava a `failed` tot i que la sessió es podia renovar.

## Causa

El 401 `INVALID_SESSION` no és reintentable i es tractava com un error definitiu.

## Correcció

Un 401 deixa l'operació `pending`, sense comptar cap intent, i atura el buidatge fins al proper `drain`. Detall a [[frontend]].

## Test de regressió

`outbox.test.ts`: el cas d'un 401.

## Lliçó

Cap: és la primera vegada que passa.
