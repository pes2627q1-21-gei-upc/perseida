---
titol: "La fila users.me no s'escrivia mai a la cache de lectura"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-66", "TG-793"]
font: "review d'oorbea a la PR #271 (08/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/queryPersistence.test.ts"
commit: "66737111"
llico: cap
etiquetes: [error-testing]
---

# En una arrencada en fred sense xarxa no es restaurava res

## Símptoma

`findCachedUserId()` retornava `null`: la base no tenia cap fila `users.me`.

## Causa

`persistQueries` només escrivia els èxits posteriors a la subscripció, i la subscripció s'activa quan `users.me` ja ha respost. Amb `staleTime: Infinity` no torna a respondre.

## Correcció

En començar a persistir es desa també el que ja és a la cache.

## Test de regressió

`frontend/src/shared/offline/queryPersistence.test.ts`: «also stores what was already loaded when it starts».

## Lliçó

Els tests d'una subscripció també han de cobrir el que ha passat abans de subscriure's.
