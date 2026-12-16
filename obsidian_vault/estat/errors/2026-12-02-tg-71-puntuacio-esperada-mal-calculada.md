---
titol: "TG-71: puntuació esperada mal calculada a mà en un test del service"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-71"]
font: "Sessió de TG-71 (02/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/test_zone_recommendation_service.py::test_tg71_c1_c8_the_zones_come_ranked_with_one_search_and_one_call"
commit: "08a825f0"
llico: cap
etiquetes: [error-testing]
---

# TG-71: puntuació esperada mal calculada a mà en un test del service

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el service ja implementat, el test seguia en vermell: esperava 33 per a Garraf i el codi en donava 35.

## Causa

El valor esperat del test estava mal calculat a mà: 0,50 · 10 + 0,35 · 50 + 0,15 · 80 = 34,5, que arrodonit cap amunt dona 35. El codi era correcte.

## Correcció

Commit `fix(test)` separat (`08a825f0`) que corregeix el valor i deixa el càlcul escrit en un comentari, abans del `feat:` del service.

## Test de regressió

El mateix test, ara amb el càlcul al comentari.

## Lliçó

Cap de nova: escriure el càlcul al costat de cada valor esperat (com ja fan els tests del domini) i comprovar-lo abans del commit `test:`.
