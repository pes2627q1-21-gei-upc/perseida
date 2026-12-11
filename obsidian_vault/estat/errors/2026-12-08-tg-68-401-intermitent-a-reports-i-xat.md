---
titol: "TG-68: 26 tests de reports i xat van fallar una vegada amb 401 a la suite completa"
tipus: error-testing
estat: obert
data: "2026-12-08"
us: ["TG-68"]
font: "Suite completa del backend en local amb -n 4 (08/12/2026, verificació de TG-840)"
fase: roig-inesperat
capa: backend
regressio: "cap encara: no s'ha reproduït"
commit: "43732338"
llico: cap
etiquetes: [error-testing]
---

# Tests de reports i xat van fallar una vegada amb 401 INVALID_SESSION a la suite completa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Una execució de la suite completa (`-n 4`, ordre aleatori) va donar 26 fallades: 24 a `tests/integration/reports/test_reports_api.py` i 2 a `tests/integration/chat/test_chat_api.py`, amb `401 INVALID_SESSION` on s'esperava 201 o 200.

## Causa

Desconeguda. Els dos fitxers sols passen (144 tests, també en paral·lel) i les tres execucions següents de la suite completa (`-n 4` i `-n auto`) han passat senceres. No toquen res de `stories`. Sembla dependre de l'ordre aleatori o del repartiment entre workers (sessions o Redis compartits).

## Correcció

Cap: es deixa oberta perquè l'equip la conegui. La llavor de `pytest-randomly` no es va desar.

## Test de regressió

Cap encara. Si torna a passar, cal desar la llavor (`--randomly-seed=<llavor>`) per reproduir-ho.

## Lliçó

Cap de moment. Si es repeteix, tractar-ho com a test inestable (quarantena) en una tasca pròpia.
