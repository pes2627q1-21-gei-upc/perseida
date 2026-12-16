---
titol: "Afegir el tipus story a la cua va trencar tests de TG-81 que recorren tots els tipus de contingut"
tipus: error-testing
estat: corregit
data: "2026-12-11"
us: ["TG-68"]
font: "TG-68, tasca TG-839 (11/12/2026): fase verda de la moderació de les publicacions de 24 h"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/test_story_moderation.py (apply sobre una publicació esborrada i apply que no toca la cua)"
commit: "pendent (la persona fa els commits)"
llico: cap
etiquetes: [error-testing, moderacio, parametritzacio]
---

# Afegir el tipus story a la cua va trencar tests de TG-81 que recorren tots els tipus de contingut

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el codi de TG-839 ja en verd, quatre casos de `backend/tests/integration/moderation/test_moderated_content.py` fallaven amb `kind=story`: `test_tg81_c4_hidden_content_is_still_loaded`, `test_tg81_c7_apply_to_a_deleted_content_does_nothing` (allow i flagged) i `test_tg81_c14_apply_leaves_the_queue_to_the_worker`.

## Causa

Aquests tests es parametritzen amb `list(ContentKind)`, però només saben crear publicacions i missatges: per a qualsevol altre tipus van a la branca dels missatges. Afegir `ContentKind.STORY` els va donar un cas que no sabien muntar. A més, la idea d'«ocultar» (TG-740) no existeix per a les publicacions de 24 h.

## Correcció

Els tres tests es parametritzen amb `KINDS = (POST, *MESSAGES)`, els tipus que saben crear. Els casos equivalents de `story` són al seu propi mòdul, `test_story_moderation.py`, on s'ha afegit el que faltava (`apply` no treu l'element de la cua).

## Test de regressió

`backend/tests/integration/test_story_moderation.py::test_tg839_a_deleted_story_has_nothing_to_moderate` i `::test_tg839_apply_leaves_the_queue_to_the_worker`.

## Lliçó

Cap: és la conseqüència prevista d'afegir un membre a un enum que els tests recorren sencer. L'ADR-0048 ja diu els passos per afegir un tipus. Un test parametritzat amb un enum sencer només ha de cobrir els valors que sap muntar.
