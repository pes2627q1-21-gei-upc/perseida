---
titol: "TG-837: el test de la taula llegia __table__ i mypy el rebutjava"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Validació del vermell de TG-837 amb implementació temporal (qa-tester, 07/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "uv run mypy sobre tests/unit/infrastructure/stories/test_tables.py"
commit: "a93d5c9b"
llico: cap
etiquetes: [error-testing]
---

# El test de la taula llegia `StoryRow.__table__` i mypy no ho acceptava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar el vermell amb la implementació temporal, `mypy` donava `"type[StoryRow]" has no attribute "__table__"` al test unitari de la taula.

## Causa

SQLModel no tipa `__table__`. Les taules d'`outings` i `events` ho resolen declarant `__table__: ClassVar[Table]`, però el test no hauria d'obligar la producció a fer-ho.

## Correcció

El test llegeix la taula de `SQLModel.metadata.tables["event_stories"]`. Es va corregir abans del commit `test:`.

## Test de regressió

No cal: `uv run mypy` sobre els tests ja ho comprova a la CI.

## Lliçó

Cap: és un detall de tipus de SQLModel ja resolt al repo.
