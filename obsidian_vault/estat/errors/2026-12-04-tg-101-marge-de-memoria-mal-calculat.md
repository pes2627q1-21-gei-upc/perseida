---
titol: "TG-101: el marge de memòria de la VM a la guia estava mal calculat"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de la tasca 4/7 (#513); infra/moderation/README.md"
fase: review
capa: infra
regressio: "manual: recàlcul de l'avís de la guia (infra/moderation/README.md)"
commit:
llico: cap
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: el marge de memòria de la VM a la guia estava mal calculat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera versió de la guia deia que el marge era d'uns 0,15 GiB o menys. Amb les mateixes xifres és d'uns 0,03 GiB.

## Causa

A 2,4 GiB disponibles només es restaven els 2300 MiB del servei, no els 128 MiB del contenidor de càrrega, tot i que el mateix avís l'esmentava.

## Correcció

Amb la correcció, l'avís diu uns 0,03 GiB i que la xifra de memòria disponible no està verificada.

## Test de regressió

No automatitzable (text de la guia): 2,4 GiB menys 2300 MiB menys 128 MiB.

## Lliçó

Cap canvi a skills ni convencions: primer cas anotat d'un càlcul erroni d'aquest tipus. Un marge s'escriu amb tots els sumands.

Component: [[moderation]].
