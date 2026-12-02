---
titol: "TG-644: l'espia d'un test de servei no passava mypy"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-644"]
font: "mypy executat pel subagent backend en verificar el verd del backend, 01/12/2026"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/test_outing_service.py::test_list_passes_the_decoded_cursor_and_limit_to_the_repository"
commit: "c1b6674d"
llico: cap
etiquetes: [error-testing]
---

# TG-644: l'espia d'un test de servei no passava mypy

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`mypy .` donava 4 errors a `test_outing_service.py` (línies 205-208), tots al test comitat com a vermell. El test passava, però la CI hauria trencat el pas de tipus.

## Causa

L'espia `spy(now, **kwargs: object)` es reassignava a `repository.list_upcoming`, i `mypy` en mode estricte no accepta `**dict[str, object]` com a arguments del mètode. El `# type: ignore[method-assign]` no cobria el segon codi. Quan es va escriure el test en vermell només es van executar `pytest` i `ruff`, no `mypy` sobre els tests.

## Correcció

L'espia es tipa amb `Any` i el retorn és `models.OutingRepositoryPage`; l'`ignore` queda només amb `[method-assign]`. `mypy .` surt net i els 25 tests del servei passen.

## Test de regressió

El mateix test, amb `uv run mypy .` net. No cal un test nou: el que ho detecta és la verificació de tipus de la CI.

## Lliçó

Cap canvi aplicat: és un cas aïllat. Per no repetir-ho, qui escrigui tests de backend hauria d'executar `mypy` sobre els fitxers de test abans del commit `test:`. Ampliar la skill `testing-tdd` o el subagent `qa-tester` amb aquest pas ho decideix la persona; no s'ha fet.
