---
titol: "TG-55: mutants supervivents als controls de rang que els value objects no feien arribar"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-55"]
font: "Mutation testing de TG-55 amb mutmut en un contenidor Linux (02/12/2026)"
fase: ci-mutants
capa: backend
regressio: "backend/tests/unit/domain/events/test_technical_data_checks.py"
commit: "dd713475"
llico: cap
etiquetes: [error-testing]
---

# TG-55: mutants supervivents als controls de rang que els value objects no feien arribar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`mutmut` sobre `app/domain/events/technical_data.py` va donar una puntuació del 59 % per a aquest fitxer: sobrevivien mutants a les fàbriques de controls de rang (`_between`, `_from_to_below`, `_one_of`, `_not_negative_duration`), com ara canviar `<=` per `<` o treure un límit. Cap test no ho notava.

## Causa

Les fàbriques de controls es construeixen **una sola vegada, en definir les classes dels value objects**, i el resultat es desa a `_CHECKS`. Els tests passaven els valors pels value objects, i per aquest camí no s'arribava a exercitar els límits de la fàbrica (la vora vàlida i el valor just després): un mutant que movia un límit sobrevivia. Només un test que cridi la fàbrica directament, en execució, el veu.

## Correcció

Tests que criden les fàbriques directament, parell a parell: la vora vàlida i el valor just després (`check(0) is True`, `check(-0.001) is False`), per a valors no finits i per a valors no llistats. La puntuació del fitxer va passar del 59 % al 100 %.

## Test de regressió

`backend/tests/unit/domain/events/test_technical_data_checks.py` (i `test_technical_data_bounds.py`, amb els límits a través dels value objects).

## Lliçó

Quan una lògica es construeix en **temps d'importació** (fàbriques, taules `_CHECKS`), els tests a través de l'objecte final no la cobreixen a les vores: cal provar la fàbrica directament, amb la vora i el valor just després. Se'n fa una proposta per a la guia de `testing-mutation` a la nota de la sessió; no s'ha editat cap skill (`.agents/skills/`). Per això la lliçó queda com a `cap` fins que la persona responsable decideixi.
