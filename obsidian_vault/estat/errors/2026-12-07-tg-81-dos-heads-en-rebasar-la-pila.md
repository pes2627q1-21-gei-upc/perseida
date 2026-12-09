---
titol: "En rebasar la pila de TG-81 sobre TG-96 van quedar dos heads d'Alembic i una fixture sense el magatzem d'imatges"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#708 i #709); PR #255 en conflicte amb develop després de fusionar TG-96 (#252, #253); rebase de l'stack #267 amb gh stack rebase (07/12/2026)"
fase: prova-manual
capa: backend
regressio: "backend/tests/integration/test_alembic.py::test_alembic_has_single_head i backend/tests/integration/test_moderation_state_migration.py::test_tg81_c8_the_revision_is_the_single_head_and_follows_the_previous_head"
commit: "a5c71727, f614ac76"
llico: skill
etiquetes: [error-testing, migracions, git, gh-stack]
---

# En rebasar la pila de TG-81 sobre TG-96 van quedar dos heads d'Alembic i una fixture sense el magatzem d'imatges

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de fusionar TG-96 (imatge a les publicacions) a `develop`, la PR #255 (1/8) va quedar en conflicte. Un cop rebasada la pila amb `gh stack rebase` i resolts els conflictes de text, van aparèixer dos errors que git no marca:

- A la 2/8, `uv run alembic heads` tornava dos heads (`a3f1c9d2b845` i `f1a96c3d2b40`). Tots els tests d'integració fallaven a la fixture amb `Multiple head revisions are present`, i també `test_alembic_has_single_head`.
- A la 3/8, `mypy` i 7 tests unitaris fallaven perquè la fixture `recording_service` cridava `PostService` sense el paràmetre `images` que TG-96 hi va afegir.

## Causa

- La migració de moderació (`a3f1c9d2b845`, 2/8) i la d'imatges de TG-96 (`f1a96c3d2b40`) penjaven totes dues de `73b992c432d4`. Es van crear en branques diferents i l'historial es va bifurcar en arribar a `develop`.
- El test de la 3/8 va crear la fixture abans que TG-96 canviés el constructor. El rebase no hi va trobar cap conflicte perquè les línies no es tocaven.

Ja havia passat a TG-78 ([[2026-12-03-tg-78-dos-heads-d-alembic]]) i dues vegades a TG-96: és una causa repetida.

## Correcció

- 2/8: `6e43872e` (`test:`; `PREVIOUS_HEAD = "f1a96c3d2b40"` i `image_path` a les columnes anteriors a la migració) i `a5c71727` (`fix:`; `down_revision = "f1a96c3d2b40"`).
- 3/8: `47acfbfb` (els dos tests d'imatge de TG-96 editen amb `submit_edit`, perquè la 3/8 esborra `Post.edit()`) i `f614ac76` (la fixture rep `images`).

Verificació per capa: 2/8, 5428 tests; 3/8, 5454 tests, `diff-cover` 100 % i `mutmut` 100 %.

## Test de regressió

`backend/tests/integration/test_alembic.py::test_alembic_has_single_head` (ja existia) i `test_tg81_c8_the_revision_is_the_single_head_and_follows_the_previous_head`, que ara fixa `f1a96c3d2b40`. La fixture la detecta `mypy app tests`.

## Lliçó

Lliçó obligatòria (tercer cas): s'afegeix a la skill `testing-integracio` (secció «Migracions» i checklist final) que cal comprovar `uv run alembic heads` abans d'obrir la PR i després de cada rebase o fusió de `develop`. També s'afegeix a [[pr-apilades-amb-gh-stack]] que, després de `gh stack rebase`, cal passar lint, tipus i la suite a cada capa abans de `gh stack push`: un rebase sense conflictes de text no vol dir que el codi compili.
