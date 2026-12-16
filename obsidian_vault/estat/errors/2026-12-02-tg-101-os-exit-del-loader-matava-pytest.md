---
titol: "TG-101: l'os._exit del carregador de models matava pytest"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); infra/moderation/tests/conftest.py"
fase: roig-inesperat
capa: backend
regressio: "infra/moderation/tests/conftest.py::survive_load_failure"
commit: "c1793c3d"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: l'os._exit del carregador de models matava pytest

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En els tests amb classificadors reals dins del procés, una fallada de càrrega acabava tota la sessió de pytest en lloc de fer fallar el test.

## Causa

El carregador acaba el procés amb `os._exit(1)` davant de qualsevol fallada, que és el comportament volgut en producció, i els tests l'executaven dins del procés de pytest.

## Correcció

Fixture `survive_load_failure`, que substitueix `app.loading.os._exit` als tests que la demanen.

## Test de regressió

És configuració dels tests (`infra/moderation/tests/conftest.py::survive_load_failure`), no un test. El final del procés en producció el continua cobrint `infra/moderation/tests/test_load_failure.py::test_tg101_load_failure_ends_the_process`.

## Lliçó

Cap: cas aïllat, propi d'aquest servei; la fixture ho documenta.

Component: [[moderation]].
