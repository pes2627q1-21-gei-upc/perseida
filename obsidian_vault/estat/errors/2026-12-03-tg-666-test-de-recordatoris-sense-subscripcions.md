---
titol: "TG-666: en fusionar develop, un test de recordatoris de TG-75 trobava l'avís de subscripcions de la fitxa"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-666", "TG-75"]
font: "Fusió de develop a feature/TG-666-subscripcio-des-del-mapa (merge b7e85ddd) i commit e9fec738 (03/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::does not bring back an old unavailable notice when a later reminder opens from the cache"
commit: "e9fec738"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, recordatoris, mocks]
---

# TG-666: en fusionar develop, un test de recordatoris de TG-75 trobava l'avís de subscripcions de la fitxa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de fusionar `develop` per resoldre el conflicte de la PR #218, el test de TG-75 `does not bring back an old unavailable notice when a later reminder opens from the cache` (`MapScreen.reminder.test.tsx`) fallava sempre: trobava un `alert` amb «No hi ha connexió. Comprova la xarxa i torna-ho a provar.».

## Causa

Interacció entre les dues branques, no un error del codi. Amb TG-666 la fitxa de l'esdeveniment carrega `GET /api/me/subscriptions` per a l'estrella. L'API simulada del test de TG-75 no responia aquesta ruta i llançava una excepció, de manera que la fitxa mostrava l'avís de subscripcions no disponibles. El test, que comprova que no queda l'avís del recordatori, el confonia amb aquest.

## Correcció

Commit `e9fec738`: l'API simulada respon `[]` a `/api/me/subscriptions`, com un usuari sense subscripcions. No canvia cap asserció ni el comportament de TG-75.

## Test de regressió

`frontend/src/features/events/components/MapScreen.reminder.test.tsx`: `does not bring back an old unavailable notice when a later reminder opens from the cache`.

## Lliçó

Cap: és el mateix cas que [[2026-12-02-tg-666-api-simulada-no-recordava-la-subscripcio]]. Quan un component afegeix una consulta, les API simulades d'altres pantalles que el munten l'han de respondre; la suite completa després de fusionar `develop` ho detecta.
