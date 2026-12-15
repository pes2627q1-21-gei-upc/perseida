---
titol: "TG-859: CI en vermell per dos heads d'Alembic en avançar develop"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-859"]
font: "CI de la PR #319 (jobs backend, e2e-admin i sonar), 14/12/2026"
fase: ci-mutants
capa: backend
regressio: "tests/integration/test_alembic.py::test_tg859_post_feed_migration_follows_user_activities"
commit: "ca37af0b"
llico: cap
etiquetes: [error-testing]
---

# La migració del feed i la de TG-862 penjaven de la mateixa revisió

## Símptoma

A la PR #319, el job `backend` fallava amb `CommandError: Multiple head revisions are present` i el servei `seed` d'`e2e-admin` acabava amb exit 255. `sonar` fallava només perquè depèn dels altres jobs. La branca sola era verda: la CI prova la fusió amb `develop`.

## Causa

`develop` va rebre `e4b7c2d9f150` (`user_activities`, TG-862) amb `down_revision = "d9a1c3e5f7b2"`, la mateixa que `f8b4e2a1c9d3`. Els commits posteriors a la review es van verificar sense portar `develop` a la branca.

## Correcció

Fusió d'`origin/develop` i `down_revision = "e4b7c2d9f150"` a `f8b4e2a1c9d3`.

## Test de regressió

`test_alembic_has_single_head` i `test_tg859_post_feed_migration_follows_user_activities`.

## Lliçó

Cap de nova: la regla ja és a la skill `testing-integracio` (comprovar `uv run alembic heads` abans d'obrir la PR i després de cada fusió de `develop`). Cal aplicar-la també abans de cada push, quan `develop` ha avançat. Vegeu [[2026-12-08-tg-68-dues-heads-i-bd-de-test-antigues]] i [[2026-12-07-tg-81-dos-heads-en-rebasar-la-pila]].
