---
titol: "TG-78: la migració de suspensió creava un segon head d'Alembic"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-78"]
font: "Review de la PR #217 (03/12/2026); CI `backend` en vermell"
fase: review
capa: backend
regressio: "backend/tests/integration/test_alembic.py::test_alembic_has_single_head"
commit: "d003b378"
llico: cap
etiquetes: [error-testing, migracions]
---

# TG-78: la migració de suspensió creava un segon head d'Alembic

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la PR #217, totes les proves que migren fallaven amb `CommandError: Multiple head revisions are present`, i també `test_alembic_has_single_head`. La CI `backend` era en vermell.

## Causa

La migració `b7d2e5f8a031` (suspensió, TG-78) i la `b7d3f1a9c205` (participants de sortides, ja a `develop`) tenien totes dues `down_revision = "0e12f3af5139"`. Es van crear el mateix dia en branques diferents i, en fusionar `develop`, l'historial es va bifurcar. Develop ja havia avançat fins a `e5a2c8f1b7d3`.

## Correcció

Fusió de `develop` (`a4921e81`) i `down_revision = "e5a2c8f1b7d3"` a la migració de suspensió (`d003b378`). `alembic heads` torna un sol head.

## Test de regressió

`backend/tests/integration/test_alembic.py::test_alembic_has_single_head` (ja existia; és el que ho va detectar).

## Lliçó

Cap: el test que ho detecta ja hi és i és a la CI. Cas aïllat (primer al registre). Si es repeteix, caldrà afegir a la skill `testing-integracio` que, abans d'obrir la PR, es fusioni `develop` i s'executi `alembic heads`.

Component: [[postgres]].
