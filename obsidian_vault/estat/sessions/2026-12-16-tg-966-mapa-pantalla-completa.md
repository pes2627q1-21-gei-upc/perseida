---
titol: "Sessió TG-966: el mapa d'esdeveniments ocupa tota la pantalla"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-966"]
font: "Issue #966 de Taiga i pla aprovat per Manel"
etiquetes: [sessio, frontend, mapa, bugfix]
---

# Sessió 2026-12-16 · El mapa d'esdeveniments ocupa tota la pantalla (TG-966)

## Objectiu

Corregir la issue #966: el mapa d'esdeveniments s'obria amb bandes negres a dalt i a baix i el botó «−» quedava desactivat en la vista inicial.

## Causa

El món de Leaflet fa 256 × 2^zoom píxels d'alt. Amb el zoom mínim a 0 i sense límit vertical, quan el contenidor és més alt que el món, o si el mapa es desplaça fora de les latituds del món, es veu el fons del contenidor.

## Canvi

- `WORLD_BOUNDS` a `src/shared/map/mapTiles.ts`: latitud ±85,0511287798 i longitud lliure (±1e6).
- Web (`EventMap.web.tsx`): `maxBounds` i `maxBoundsViscosity: 1` al `MapContainer` i el component `FillWithWorld`, que fixa el zoom mínim amb `getBoundsZoom(WORLD_BOUNDS, true)` i el torna a calcular a cada `resize`.
- Mòbil (`leafletHtml.ts`): les mateixes opcions i la funció `fillWithWorld` a la pàgina del WebView.
- TDD: `test:` (c35a9f76) abans del `fix:` (b2a5fb28). Detall a [[frontend#Mapa d'esdeveniments (TG-52)]].

## Verificació

- Jest a `shared/map`, `events` i `outings`: 100 suites i 1292 tests en verd. `tsc --noEmit` i ESLint dels fitxers canviats, nets.
- Simulació de Leaflet 1.9.4 a jsdom amb contenidors de 390×844, 1920×1080, 2560×1600 i 800×300: cap banda en obrir, en intentar allunyar ni en desplaçar fins als pols; només 1 px d'arrodoniment de Leaflet a la vora sud amb 1080 i 1600 d'alt. El desplaçament horitzontal continua lliure.
- Pendent: provar-ho en un navegador real i en un dispositiu mòbil.

## Fora de l'abast

- El selector de lloc de les sortides (`LocationMap`, `pickerHtml.ts`) té el mateix comportament i no s'ha tocat.
- `pnpm lint` sencer falla en local per salts de línia CRLF del checkout de Windows en fitxers no tocats; no té relació amb aquesta issue.
