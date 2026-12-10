---
titol: "La traça del worker i de SQLAlchemy podia escriure el text moderat al log"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, review de la 4/8 (reviewer-arquitectura i agent principal)"
fase: review
capa: backend
regressio: "backend/tests/unit/application/moderation/test_moderation_worker.py; backend/tests/integration/test_scheduler_lifecycle.py"
commit: "278ea951"
llico: cap
etiquetes: [error-testing, moderacio, seguretat]
---

# La traça del worker i de SQLAlchemy podia escriure el text moderat al log

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La review va veure que `logger.exception` del worker escrivia la traça sencera. L'agent principal va comprovar que l'engine no amagava els paràmetres SQL i que un `ValidationError` de pydantic en reconstruir una publicació porta el text a `input_value`.

## Causa

El worker registrava la traça i el missatge de l'excepció, i l'engine global es creava sense `hide_parameters`: tots dos poden contenir el contingut de l'usuari.

## Correcció

El worker registra només el tipus d'excepció, el tipus de contingut, l'id i els intents (`1feddd54`); l'engine de `main.py` es crea amb `hide_parameters=True` (`278ea951`). Vermells `30e5be13` i `da2acc7a`.

## Test de regressió

Tests del worker (el log no porta el text ni la traça) i de l'arrencada (l'engine amaga els paràmetres).

## Lliçó

Ja és la regla de [[seguretat]] i d'ADR-0041 (logs sense contingut); el cas nou és que les excepcions de pydantic i de SQLAlchemy també el porten. Queda documentat a [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]]. Sense canvi de skill.
