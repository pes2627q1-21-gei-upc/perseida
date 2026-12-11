---
titol: "TG-841: llegir __metadata__ d'un Annotated no passa mypy"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Escriptura dels tests de TG-841 (qa-tester, 08/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "uv run mypy sobre tests/unit/infrastructure/stories/test_stories_dependencies.py"
commit: "90223a80"
llico: cap
etiquetes: [error-testing]
---

# mypy rebutjava StoryServiceDep.__metadata__ al test del provider

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`mypy` donava `attr-defined` en llegir `StoryServiceDep.__metadata__`.

## Causa

`__metadata__` no forma part de la interfície tipada d'`Annotated`.

## Correcció

El test fa servir `typing.get_args(StoryServiceDep)`.

## Test de regressió

No cal: `uv run mypy` ja ho comprova.

## Lliçó

Cap: per inspeccionar un `Annotated`, `typing.get_args`.
