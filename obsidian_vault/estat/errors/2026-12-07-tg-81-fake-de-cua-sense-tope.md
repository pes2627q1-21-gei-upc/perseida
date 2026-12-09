---
titol: "Un fake de la cua sense límit de crides penjava la suite amb una mutació"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, vermell del cicle B (0d12bf68)"
fase: ci-mutants
capa: backend
regressio: "backend/tests/fakes/moderation.py (FakeModerationQueue, claim_limit)"
commit: "0d12bf68"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un fake de la cua sense límit de crides penjava la suite amb una mutació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar el vermell amb mutacions en un worktree d'un sol ús, una mutació del bucle del worker va fer que la suite no acabés mai.

## Causa

`FakeModerationQueue.claim_next` tornava sempre un element. Amb el bucle mutat (sense sortida ni espera), el test no acabava.

## Correcció

El fake té un límit de crides (`claim_limit`): passat el límit, el test falla en lloc de penjar-se.

## Test de regressió

Els tests de `tests/unit/application/moderation/test_moderation_worker.py` fan servir el fake amb el límit.

## Lliçó

Els fakes que alimenten un bucle infinit han de tenir un límit de crides. Primer cas; sense canvi de skill.
