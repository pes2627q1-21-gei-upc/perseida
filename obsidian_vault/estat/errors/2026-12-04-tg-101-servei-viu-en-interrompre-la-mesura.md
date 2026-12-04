---
titol: "TG-101: interrompre la mesura deixava el servei en marxa"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de la tasca 4/7 (#513); commits adca8f52, 3f117dc8, aba4a047 i 83a21902"
fase: review
capa: infra
regressio: "infra/scripts/test_measure_moderation.py::CleanupTest i ::InterruptStopsServiceFirstTest"
commit: "3f117dc8"
llico: cap
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: interrompre la mesura deixava el servei en marxa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

- A `adca8f52` el servei s'arrencava a mà i l'script només eliminava el contenidor de càrrega: en interrompre'l, el servei continuava en marxa.
- A `3f117dc8`, en interrompre, encara es llegien dades del servei abans d'eliminar-lo, de manera que una lectura encallada n'ajornava l'aturada.

## Causa

El cicle de vida del contenidor que gasta memòria no era responsabilitat de qui el mesurava, i després la neteja depenia de lectures prèvies.

## Correcció

A `3f117dc8` l'script crea, arrenca i elimina els dos contenidors. A `83a21902` una execució avortada o interrompuda elimina primer el servei sense llegir-lo.

## Test de regressió

`infra/scripts/test_measure_moderation.py::CleanupTest` i `::InterruptStopsServiceFirstTest`, afegits a `aba4a047`. La primera correcció (`3f117dc8`) va entrar sense un test del cicle de vida.

## Lliçó

Cap canvi a skills ni convencions per aquesta causa: qui arrenca un recurs de risc l'ha d'aturar. L'ordre entre aturar i operacions que es poden encallar és la causa repetida de [[2026-12-04-tg-101-vigilancia-encallada-amb-docker]].

Component: [[moderation]].
