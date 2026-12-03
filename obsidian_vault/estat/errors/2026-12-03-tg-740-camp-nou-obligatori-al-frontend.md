---
titol: "TG-740: el camp hidden de l'API va trencar el typecheck del frontend"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-740"]
font: "Branca feature/TG-740-ocultar-backend, commit 25633af3 (03/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/direct-chat/directMessages.test.ts"
commit: "25633af3"
llico: cap
etiquetes: [error-testing, openapi, contracte, xat, moderacio]
---

# TG-740: el camp hidden de l'API va trencar el typecheck del frontend

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de regenerar `openapi.json` i `schema.d.ts`, `pnpm typecheck` donava 41 errors en vuit fitxers: `Property 'hidden' is missing`.

## Causa

Un camp de resposta amb valor per defecte (`hidden: bool = False`) surt com a obligatori a l'esquema de resposta i, per tant, a `schema.d.ts`. Tres llocs de l'app construeixen missatges sense passar per l'API: el missatge que arriba pel WebSocket (`directEvent`), la conversió a missatge del xat (`asChatMessage`) i l'acusament del missatge propi (`useLiveConversation`). La resta eren fixtures dels tests.

## Correcció

Commit `25633af3`: `hidden: false` als missatges en directe, `asChatMessage` conserva `hidden` (amb test previ a `directMessages.test.ts`) i els fixtures (`makeMessage`, files de converses) porten el camp. La PR del backend deixa el frontend compilant.

## Test de regressió

`frontend/src/features/direct-chat/directMessages.test.ts` i el typecheck.

## Lliçó

Cap: [[2026-11-22-tg-352-copia-openapi-desfasada]] ja obliga a regenerar la còpia; en regenerar-la, cal passar també el typecheck del frontend dins la mateixa PR.
