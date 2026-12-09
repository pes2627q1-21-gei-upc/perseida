---
titol: "Un error inesperat repetit bloquejava tota la cua de moderació"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, review de la 4/8 (reviewer-arquitectura)"
fase: review
capa: backend
regressio: "backend/tests/unit/application/moderation/test_moderation_worker.py (errors inesperats i límit de 10)"
commit: "18b5f0e8"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un error inesperat repetit bloquejava tota la cua de moderació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La review va veure que una excepció inesperada a `load`, `apply` o `complete` (per exemple, una publicació antiga que ja no valida en reconstruir-la) feia tornar el mateix element cada segon, també amb la moderació apagada.

## Causa

El worker només ajornava els errors del servei (`ExternalServiceError` de l'avaluador). Qualsevol altra excepció sortia fins al bucle sense `fail`, i `claim_next` tornava el mateix element, el més antic.

## Correcció

Un error inesperat després de `claim_next` fa `fail` amb `retry_delay`; al 10è intent (`UNEXPECTED_FAILURE_LIMIT`), `apply(flagged)` i `complete` (revisió humana). Si aquest `apply` falla, `fail` amb l'espera màxima i error al log. Mai s'aprova. Vermell `abb8b49f`, verd `18b5f0e8`.

## Test de regressió

`tests/unit/application/moderation/test_moderation_worker.py` (errors inesperats a cada pas, límit de 10, `apply` de revisió que falla).

## Lliçó

Cas propi del disseny del worker; queda a [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]]. Sense canvi de skill.
