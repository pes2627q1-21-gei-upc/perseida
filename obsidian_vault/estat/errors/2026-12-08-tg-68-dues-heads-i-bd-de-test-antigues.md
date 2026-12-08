---
titol: "TG-68: la migració d'event_stories deixava dues heads en fusionar develop"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Revisió de reviewer-arquitectura (08/12/2026) i tests de migracions després del merge de develop"
fase: review
capa: backend
regressio: "tests/integration/test_alembic.py::test_alembic_has_single_head"
commit: "65eaab9a"
llico: convencio
etiquetes: [error-testing]
---

# La migració d'event_stories i la de TG-66 penjaven de la mateixa revisió

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La revisió va detectar que `develop` havia rebut la migració `f3c6a9d2e481` (TG-66) amb `down_revision = "f1a96c3d2b40"`, la mateixa que la nostra `d3d845ee2cb0`. Després del merge, `test_alembic_has_single_head` fallava amb `MultipleHeads`. En arreglar-ho, 9 tests de migracions fallaven amb `constraint "uq_outings_author_id" ... does not exist`.

## Causa

Dues branques van crear migracions en paral·lel sobre la mateixa head. Les 9 fallades posteriors eren de les BD de test, que conservaven l'esquema de la cadena antiga (`perseida_ci` i `perseida_ci_gwN`).

## Correcció

Merge de `origin/develop` a la branca, `down_revision = "f3c6a9d2e481"` a `d3d845ee2cb0` i esborrat de totes les BD de test; després, els 21 tests de migracions passen.

## Test de regressió

`tests/integration/test_alembic.py::test_alembic_has_single_head`.

## Lliçó

Es repeteixen dues lliçons: [[2026-12-03-tg-78-dos-heads-d-alembic]] i [[2026-12-03-tg-96-bd-dels-workers-amb-la-migracio-d-una-altra-branca]]. Passen a ser obligatòries en una US amb migració: abans de demanar la PR, portar `develop` a la branca i comprovar `uv run alembic heads`; i, després de canviar la cadena de migracions, esborrar totes les BD de test (`perseida_ci*`), no només la principal.
