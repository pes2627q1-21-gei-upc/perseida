---
titol: "El mutation testing s'aturava amb fitxers de domini sense funcions"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "TG-101 (#514), commits 099d885f i 863bad09; branca feature/TG-101-moderation-client"
fase: ci-mutants
capa: backend
regressio: "backend/tests/unit/scripts/test_run_mutmut_diff.py"
commit: 863bad09
llico: cap
etiquetes: [error-testing, moderacio]
---

# El mutation testing s'aturava amb fitxers de domini sense funcions

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`backend/scripts/run_mutmut_diff.py` passava a mutmut fitxers de domini canviats que no tenen cap funció, i el pas no podia acabar bé.

## Causa

El filtre només excloïa `ports.py`. Un fitxer sense funcions ni mètodes no genera cap mutant.

## Correcció

L'script omet qualsevol fitxer de domini sense funcions. En aquest canvi no en queda cap, així que **no hi ha mutation score** (omès, no superat). El missatge «Cap fitxer de domini ... modificat» és inexacte en aquest cas: anotat, no corregit.

## Test de regressió

`backend/tests/unit/scripts/test_run_mutmut_diff.py` (commit `099d885f`).

## Lliçó

Cap canvi de skill. El filtre queda descrit a [[testing]].
