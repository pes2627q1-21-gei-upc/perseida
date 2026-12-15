---
titol: "TG-950 · Redisseny del resum de l'esdeveniment"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-950"]
font: "US TG-950 de Taiga i adjunt «Mejoras app perseida (2)»"
etiquetes: [sessio, frontend, esdeveniments, accessibilitat]
---

# Sessió 2026-12-15 · TG-950 Redisseny del resum de l'esdeveniment

## Objectiu

Ordenar el resum que s'obre en tocar un esdeveniment (`EventSheet`, full inferior al mòbil i panell lateral a l'escriptori) perquè es vegi primer què, quan i on, amb blocs agrupats i sense informació repetida, segons el dibuix de la persona. Només disseny i organització; no canvia dades ni lògica dels esdeveniments.

## Què s'ha fet

- **TG-955 · Barra d'accions** (`EventActionBar`): Chat, Calendari, Zones, Sortides i Fitxa, amb icona, etiqueta curta i `TelescopeIcon` pròpia (SVG). Acció nova `onShowChat` (`/chat/{id}`).
- **TG-956 · Fila de fotos, visor i «+»** (`EventPostsStrip`, `PhotoViewerModal` i prop `eventId` a `NewPostModal`). Més endavant, `EventPostsStrip` es va substituir per `EventPhotoCarousel`.
- **TG-957 · `EventSheet` recol·locat**: capçalera sense categoria ni «Actiu ara», blocs i barra fixa a baix; sense històries, feed, `BestPhoto`, botons en columna ni punts de trobada.
- **TG-960 · Carrusel de fotos** de totes les pàgines amb scroll lateral, que substitueix la foto principal i la fila de miniatures.
- **TG-961 · Ajustos de la primera review**: test `mapSheetFocus`, clau pròpia `posts.viewer.close` i retirada de `EventPosts`, `BestPhoto`, `EventStories` i `AddToCalendarButton` amb els seus tests i claus.
- **TG-962 · Fotos al final del resum**: miniatures quadrades amb el «+» rodó fix fora del scroll; sense fotos només el «+».
- **TG-958 · Tancament**: cinc claus `events.*` sense ús retirades, vault i revisió final amb `reviewer-arquitectura`.
- **TG-963 · Ajustos de la revisió final**: la barra passa a dues files si no hi caben les accions (320 pt o lletra gran), anell de focus i tancament de modals del carrusel amb test, «Cerrar la foto» en castellà i correcció d'un test intermitent real ([[2026-12-15-tg-950-peticio-doble-al-final-del-carrusel]]).
- TDD: cada tasca té els commits `test:` abans dels `feat:`/`fix:`.

## Decisions preses

Totes les va prendre la persona, que és qui decideix el disseny.

- Es treballa sobre el resum (`EventSheet`) i no sobre la fitxa tècnica `/events/[id]`.
- Només es mostren les fotos associades i qui les ha pujat; les publicacions de text no surten. Tocar una foto l'amplia en un visor, amb el nom de qui l'ha pujat.
- Sense foto gran a dalt «per ara». Secció de fotos al final, miniatures amb scroll lateral i el «+» fix a la dreta.
- Es treuen del resum la categoria, «Actiu ara», les històries, el feed i els punts de trobada (el mateix que Sortides; la ruta `/meeting-points` es manté).
- Etiquetes curtes a la barra i telescopi dibuixat en SVG per a Zones.
- La barra passa a dues files quan no hi caben les etiquetes (en lloc de scroll lateral o lletra reduïda).
- Es retiren dins aquesta US els quatre components sense ús.
- No hi ha ADR nova: no canvia l'arquitectura; la descripció és a [[frontend]], secció «Resum de l'esdeveniment (TG-950)».

## Deute explícit

- **Sense ús a producció, no esborrat**: `PostItem`, `PhotoVote`, `usePhotoVotes`, `StoryBubble`, `StoryViewer`, `useStories` (i la seva API) i `PostModerationListener`. Mentre hi siguin, no hi ha cap lloc de l'app des d'on pujar una història. Cal decidir si les històries tornen o se les retira.
- La ruta `/meeting-points` i `features/meeting-points` no tenen entrada des del resum.
- L'`onEndReached` del carrusel només es torna a disparar quan el contingut canvia de mida: amb pocs resultats i una pàgina següent sense fotos pot quedar alguna foto sense carregar.
- El listener d'Escape del visor és redundant amb `onRequestClose` del `Modal`.

## Verificació

- Tests: la suite completa del frontend és verda (464 suites, 6412 tests); `tsc` i eslint surten nets.
- Cobertura del codi nou: 100 % de línies a `EventActionBar`, `TelescopeIcon`, `EventSheet`, `EventPhotoCarousel`, `PhotoViewerModal` i `NewPostModal` (mínim exigit: 90 %). Mutants: 215 en 7 fitxers a la PR, per sota del límit orientatiu de 400; no s'ha executat el run complet de Stryker, només s'ha llegit el recompte.
- Revisions de `reviewer-arquitectura`: dues, cap troballa crítica oberta.
- Pendent de comprovar a mà: veure la hoja a la web (mòbil i escriptori).

## Canvis al vault

- [[frontend]]: secció nova «Resum de l'esdeveniment (TG-950)» i correccions a les seccions de publicacions, històries, sortides, punts de trobada, zones i calendari.
- [[model-de-domini]]: referència al component de fotos.
- Nota d'error: [[2026-12-15-tg-950-peticio-doble-al-final-del-carrusel]].
- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Decidir què fer amb el codi d'històries i de vot de fotos sense ús.
- [ ] Obrir la PR des de `feature/TG-950-detall-esdeveniment` cap a `develop`, quan la persona ho demani.
- [ ] Revisió per una persona que no sigui l'autora i CI verda.
- [ ] Tancar les subtasques de Taiga (TG-955 a TG-958 i TG-960 a TG-963) i passar la US a «Ready for test».

## US de Taiga

- TG-950, amb les tasques TG-955, TG-956, TG-957, TG-958, TG-960, TG-961, TG-962 i TG-963.
