---
titol: "TG-54: recompte esperat mal calculat a mà en un test del client de JPL"
tipus: error-testing
estat: obert
data: "2026-12-02"
us: ["TG-54"]
font: "Sessió de TG-54 (02/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/infrastructure/asteroids/test_jpl_client.py::test_tg54_c7_a_row_with_a_missing_or_wrong_value_is_left_out"
commit: "3cbcb9e2"
llico: skill
etiquetes: [error-testing]
---

# TG-54: recompte esperat mal calculat a mà en un test del client de JPL

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el client ja implementat, el test seguia en vermell: esperava 21 aproximacions i el codi en donava 20.

## Causa

El fixture té 23 files i el test n'espatlla 3: n'han de quedar 20. El valor esperat estava calculat a mà i malament; el codi era correcte.

## Correcció

Commit `fix(test)` separat (`3cbcb9e2`) amb el càlcul al comentari, abans del `feat:` del client.

## Test de regressió

El mateix test.

## Lliçó

Mateixa causa que [[2026-12-02-tg-71-puntuacio-esperada-mal-calculada]], el mateix dia: un valor esperat calculat de cap. Com que es repeteix, la lliçó és obligatòria. Proposta per a la skill `testing-tdd` (cal la decisió de l'equip i `sync-skills`): abans del commit `test:`, cada valor esperat que surt d'un càlcul o d'un recompte porta el càlcul escrit al costat i, si el codi encara no existeix, es comprova a part (amb Python o a mà, pas per pas). Mentre no hi sigui, es fa així en aquesta US.
