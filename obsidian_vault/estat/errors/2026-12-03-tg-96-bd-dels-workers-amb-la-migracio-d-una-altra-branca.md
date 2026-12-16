---
titol: "TG-96: les bases de dades dels workers de pytest es van quedar a la migració d'una altra branca"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-96", "TG-740"]
font: "Suite del backend amb -n 15 en canviar de feature/TG-740-ocultar-backend a feature/TG-96-imatges-backend (03/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/conftest.py"
commit: "cap"
llico: cap
etiquetes: [error-testing, alembic, migracions, pytest-xdist, entorn-local]
---

# TG-96: les bases de dades dels workers de pytest es van quedar a la migració d'una altra branca

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb `pytest -n 15`, 1.181 tests d'integració donaven error amb `Can't locate revision identified by 'c4d7e2a9f740'`, i tots passaven sols.

## Causa

Cada worker de xdist fa servir la seva base de dades (`perseida_ci_gw0` … `gw14`), que `tests/integration/conftest.py` crea si no hi és i migra a `head`. S'havien migrat a la branca de TG-740 (`c4d7e2a9f740`), i la de TG-96 no té aquesta revisió: Alembic no pot ni pujar ni baixar. Havia baixat la base de dades principal, però no les dels workers.

## Correcció

Esborrar les bases de dades dels workers (`DROP DATABASE perseida_ci_gwN WITH (FORCE)`); el conftest les torna a crear. Cap canvi al codi: a la CI cada execució té un contenidor nou.

## Test de regressió

Cap: és l'entorn local. La suite sencera torna a passar.

## Lliçó

Cap. En local, en canviar a una branca que no té l'última migració aplicada, cal baixar o esborrar també les bases de dades dels workers, no només la principal.
