---
titol: "TG-101: la memòria deixava de vigilar-se si una ordre de Docker s'encallava"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de la tasca 4/7 (#513); commits 3f117dc8, aba4a047 i 83a21902"
fase: review
capa: infra
regressio: "infra/scripts/test_measure_moderation.py::HostMemoryWatchedWhileDockerHangsTest"
commit: "83a21902"
llico: convencio
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: la memòria deixava de vigilar-se si una ordre de Docker s'encallava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Mentre una ordre de Docker no responia, o durant l'arrencada del servei, no es comprovava la memòria del host ni s'avortava.

## Causa

La comprovació de memòria era al mateix flux seqüencial que les ordres de Docker, i només començava amb la càrrega.

## Correcció

A `83a21902` la memòria es vigila en un fil a part, des d'abans d'arrencar el servei.

## Test de regressió

`infra/scripts/test_measure_moderation.py::HostMemoryWatchedWhileDockerHangsTest` (vermell a `aba4a047`).

## Lliçó

Causa repetida: una acció de seguretat en sèrie darrere d'una operació que es pot bloquejar, com a [[2026-12-04-tg-101-avisos-bloquejaven-la-neteja]]. Recollida com a convenció a [[testing#Retroalimentació dels errors trobats (TG-657)]]: les guardes i la neteja no depenen d'E/S ni d'ordres externes que es puguin bloquejar, i cadascuna es prova amb aquesta operació bloquejada.

Component: [[moderation]].
