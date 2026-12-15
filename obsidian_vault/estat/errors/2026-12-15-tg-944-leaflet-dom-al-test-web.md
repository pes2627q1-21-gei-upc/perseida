---
titol: "TG-944: Leaflet necessita un DOM en el test web del mapa"
tipus: error-testing
estat: obert
data: "2026-12-15"
us: ["TG-944"]
font: "Suite Jest LocationMap.web.test.tsx dins Docker durant el cicle TDD de TG-944"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/LocationMap.web.test.tsx (mock de react-leaflet amb divIcon de Leaflet)"
commit:
llico: cap
etiquetes: [error-testing, frontend, leaflet, jest]
---

# TG-944: Leaflet necessita un DOM en el test web del mapa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El typecheck i tres suites enfocades van passar; la suite `LocationMap.web.test.tsx` s'aturava abans dels tests amb `ReferenceError: document is not defined` a `leaflet/Browser.js:19`.

## Causa

La implementació importa `divIcon` de Leaflet, que llegeix `document` a l'import, mentre que Jest usa l'entorn React Native sense DOM i el mock existent de `react-leaflet` no substituïa el mòdul `leaflet`.

## Correcció

Afegir al test web un mock local de `leaflet.divIcon` que retorna les opcions de la icona; la suite verifica les propietats de la icona sense carregar el DOM real de Leaflet.

## Test de regressió

`frontend/src/features/outings/components/LocationMap.web.test.tsx`.

## Lliçó

Cap: cas puntual del test web de Leaflet. Els components d'aquest suite ja substitueixen react-leaflet, així que substituir també `divIcon` manté el test sense DOM.
