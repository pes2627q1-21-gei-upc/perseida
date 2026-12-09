---
titol: "TG-62: Sonar S5863 en comparar els ids de dues crides iguals"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Quality Gate de la PR #287 (09/12/2026)"
fase: ci-mutants
capa: backend
regressio: "backend/tests/unit/domain/follows/test_models.py::test_tg62_c2_create_generates_a_new_id_each_time"
commit: "cf4e75f69"
llico: cap
etiquetes: [error-testing]
---

# TG-62: Sonar S5863 en comparar els ids de dues crides iguals

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Sonar marcava `Follow.create(a, b).id != Follow.create(a, b).id` com a «mateix valor a banda i banda» i el Quality Gate quedava en vermell.

## Causa

El test comparava dues expressions idèntiques en una línia.

## Correcció

Dues variables (`first`, `second`) i `assert first.id != second.id`.

## Test de regressió

backend/tests/unit/domain/follows/test_models.py::test_tg62_c2_create_generates_a_new_id_each_time

## Lliçó

Cap canvi de convenció: Sonar ho veu a la PR i es corregeix. Un cop el motiu és el nom de la regla, no es suprimeix.
