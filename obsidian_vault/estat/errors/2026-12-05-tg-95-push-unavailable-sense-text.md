---
titol: "TG-95: el codi PUSH_UNAVAILABLE de /api/admin no tenia text al frontend"
tipus: error-testing
estat: corregit
data: "2026-12-05"
us: ["TG-95", "TG-73"]
font: "Test nou de TG-95 (adminErrors.test.ts, 05/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/i18n/adminErrors.test.ts"
commit: "c337f0df"
llico: cap
etiquetes: [error-testing, frontend, errors, i18n]
---

# TG-95: el codi PUSH_UNAVAILABLE de /api/admin no tenia text al frontend

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`/api/admin/devices/push-test` i `/api/admin/events/{event_id}/push-test` poden respondre `PUSH_UNAVAILABLE` (503), que era al catàleg de codis però no a `errors.*` de `locales/{ca,es,en}.json`. El panell hauria mostrat el missatge genèric.

## Causa

Els endpoints de prova de notificacions no tenen pantalla al panell, i ningú no en va afegir el text. No hi havia cap comprovació que creués els codis de l'OpenAPI amb els locales.

## Correcció

Text de `PUSH_UNAVAILABLE` en ca/es/en, copiat del catàleg de codis de la skill `gestio-errors`.

## Test de regressió

`adminErrors.test.ts` llegeix `openapi/openapi.json`, recull els codis citats a les respostes de `/api/admin/*` i exigeix `errors.<CODE>` als tres idiomes.

## Lliçó

Cap: el test nou ho comprova a partir d'ara per a tots els endpoints d'administració.
