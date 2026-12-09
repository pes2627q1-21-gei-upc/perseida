---
titol: "Un mutant del bucle del worker va deixar un pytest orfe durant dues hores"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, validació del vermell del cicle B"
fase: ci-mutants
capa: backend
regressio: "cap (procés de validació, no codi)"
commit: "b43cef41"
llico: skill
etiquetes: [error-testing, moderacio]
---

# Un mutant del bucle del worker va deixar un pytest orfe durant dues hores

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar a mà les mutacions del vermell del cicle B en un worktree d'un sol ús, un `pytest tests/unit/application/moderation` va quedar viu més de dues hores, orfe després d'esborrar el worktree.

## Causa

Una mutació del bucle `run()` del worker no acabava, i la validació es va llançar sense `timeout`. És la mateixa causa que [[2026-12-07-tg-81-fake-de-cua-sense-tope]]: un bucle sense límit en validar mutacions.

## Correcció

Es va matar el procés. A partir d'ara les validacions a mà de mutacions es llancen amb `timeout`, i els fakes que alimenten bucles tenen un límit de crides.

## Test de regressió

No n'hi ha: és un pas del procés. La regla és a la skill `testing-tdd` («Què NO fer»).

## Lliçó

Segon cas de la mateixa causa: la lliçó passa a ser obligatòria i entra a la skill `testing-tdd`.
