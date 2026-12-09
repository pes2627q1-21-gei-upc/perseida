---
titol: "Dades d'una persona que podien quedar després de l'esborrat"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-66", "TG-793"]
font: "review de saimonSaysClapYourHands a les PR #239 i #271 (08/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/db.test.ts, queryPersistence.test.ts"
commit: "db0d69ab, 017102d4"
llico: cap
etiquetes: [error-testing]
---

# El criteri 7 fallava en camins d'error i en una cursa

## Símptoma

La persona següent podia llegir dades de l'anterior: si la marca de l'esborrat no es podia llegir o escriure, o si una consulta responia després de l'esborrat del tancament de sessió.

## Causa

L'error de llegir la marca es tractava com «res pendent», la marca era l'únic record de l'esborrat pendent i la subscripció de la cache continuava escrivint fins que React la desmuntava.

## Correcció

L'esborrat pendent es recorda també en memòria, la base no s'obre si la marca no es pot llegir i un esborrat atura les escriptures de la cache.

## Test de regressió

`frontend/src/shared/offline/db.test.ts`: «a wipe that fails». `frontend/src/shared/offline/queryPersistence.test.ts`: «no data of a person for the next one».

## Lliçó

Quan una protecció depèn d'un magatzem, cal un test de cada operació d'aquell magatzem que falla.
