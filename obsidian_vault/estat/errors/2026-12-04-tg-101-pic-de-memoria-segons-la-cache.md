---
titol: "TG-101: el veredicte de memòria depenia de la memòria cau del host"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Proves de càrrega locals de la tasca 4/7 (#513); infra/moderation/README.md; decisió de l'equip sobre el criteri 3"
fase: prova-manual
capa: infra
regressio: "manual: guia de mesura (infra/moderation/README.md)"
commit:
llico: cap
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: el veredicte de memòria depenia de la memòria cau del host

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El mateix contenidor donava un `memory.peak` de 1305-1626 MiB amb la memòria cau calenta i arribava al límit de 2300 MiB amb la memòria cau buida o segons el seu estat, sense OOM. El veredicte sobre el llindar de 2,2 GiB no era reproduïble.

## Causa

`memory.peak` inclou memòria cau de fitxers, i els fitxers dels pesos només es comptabilitzen al contenidor si és ell qui els llegeix primer. El criteri no definia què es mesurava ni en quin estat.

## Correcció

La guia (`infra/moderation/README.md`) obliga a buidar la memòria cau (`drop_caches`) abans de cada mesura. La definició del criteri és a [[moderation]].

## Test de regressió

No automatitzat: l'script no buida la memòria cau ni comprova que s'hagi fet. Es comprova a mà seguint la guia.

## Lliçó

Cap canvi a skills ni convencions: primer cas anotat. Un llindar de memòria ha de dir quina mètrica es llegeix i en quin estat del host.

Component: [[moderation]].
