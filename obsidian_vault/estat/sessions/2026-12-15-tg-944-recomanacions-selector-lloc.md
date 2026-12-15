---
titol: "Sessió TG-944: recomanacions i pin del selector de lloc"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-944"]
font: "Pla aprovat; Taiga TG-944; AGENTS.md"
etiquetes: [sessio, frontend, backend, android, docker, taiga]
---

# Sessió 2026-12-15 · Recomanacions i pin del selector de lloc

## Objectiu

Corregir els exemples de recomanacions perquè n'hi hagi diversos que compleixin `watch_party`, i donar feedback persistent quan es tria el centre del mapa.

## Què s'ha fet

- Afegits dos locals sintètics complets al mock Spotwise del backend i als fixtures; es conserva el cas incomplet perquè continuï filtrant-se.
- Quan es confirma el centre, es fixa el pin turquesa sobre el punt triat i s'omplen latitud i longitud. Web i mòbil comparteixen la mateixa ubicació; el moviment reduït desactiva l'animació.
- Revisió d'arquitectura sense troballes.
- Compilat l'APK E2E amb Docker i provat el flux al Pixel 10 Pro. El backend Docker ha retornat tres recomanacions completes per una ubicació de Barcelona; l'element incomplet no apareix.
- Captures del mòbil: ![[tg-944-pixel-10-pro.png]] i ![[tg-944-pixel-10-pro-recommendations.png]].
- L'opció `stay_on_while_plugged_in` era `0`; es va posar temporalment a `3` per la prova i s'ha restaurat a `0`.

## Decisions preses

- Sense canvis al contracte/API pública, a filtres o al radi de 1.500 m. Les dades noves són sintètiques i només amplien el mock.
- El pin web i mòbil continua sent no interactiu; la posició del mapa es confirma amb el control existent.

## Verificacions

- Docker frontend: typecheck, lint i 78 proves enfocades correctes.
- Docker backend: 118 proves dels mòduls de meeting points correctes.
- Docker frontend complet amb l'entorn E2E net: 457 suites i 6.297 proves correctes.
- Docker Stryker del frontend: 90,48% de mutació (llindar mínim 70%).
- Després del primer CI, corregides les línies massa llargues dels tests nous i el format pendent d'un test existent del router. Actualitzades quatre expectatives antigues dels tests per reflectir els tres locals del mock.
- Docker local: Ruff i 12 proves unitàries focals correctes després d'actualitzar les expectatives.
- CI GitHub del commit `dfdfcc4e`: backend, E2E admin, frontend, Stryker i Sonar correctes.
- APK Android E2E: build correcte; prova manual Pixel 10 Pro amb pin, coordenades i tres locals recomanats.

## Canvis al vault

- ![[tg-944-pixel-10-pro.png]]
- ![[tg-944-pixel-10-pro-recommendations.png]]
- [[2026-12-15-tg-944-expo-metro-no-arriba-al-pixel]]
- [[2026-12-15-tg-944-expo-go-native-module-missing]]
- Aquesta nota de sessió.

## Estat de lliurament

- PR #341 en Ready for review amb CI verd i captures a la descripció; TG-944 en `Ready for test`.

## US de Taiga

- TG-944 — `Ready for test`.
- PR #341 — Ready for review, assignada a Oriol Orbea Suari, etiqueta `bug` i cinc revisors habituals.
