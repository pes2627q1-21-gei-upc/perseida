---
titol: "TG-78: la PR del backend no actualitzava el vault"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-78"]
font: "Segona review de la PR #217 (04/12/2026)"
fase: review
capa: backend
regressio: "No automatitzable: és documentació; es comprova amb la DoD a la review"
commit: "22d0338e"
llico: cap
etiquetes: [error-testing, vault, dod]
---

# TG-78: la PR del backend no actualitzava el vault

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La PR #217 es fusiona sola a `develop`, però el model de domini, l'API i l'ADR-0023 no deien res dels camps ni dels endpoints de suspensió (criteri 17).

## Causa

S'havia previst actualitzar el vault a la PR 2 (frontend), però la [[definition-of-done]] demana el vault al dia **abans de fusionar** cada PR.

## Correcció

[[model-de-domini]], [[api]] i una esmena a [[0023-convencions-del-model-de-dades|ADR-0023]] (`22d0338e`); `no-store` a `/api/admin` a [[seguretat]] i a l'ADR-0024 (`60380a74`).

## Test de regressió

No es pot automatitzar: es comprova a la review amb la DoD.

## Lliçó

Cap: la DoD ja ho diu. En una US repartida en diverses PR, cada PR porta la part del vault del codi que fusiona.
