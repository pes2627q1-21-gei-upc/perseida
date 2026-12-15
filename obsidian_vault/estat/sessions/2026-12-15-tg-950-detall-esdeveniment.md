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
- **TG-964 · Pàgina del resum (T9)**: el resum deixa de ser una hoja translúcida i passa a ser la pàgina `/events/summary/[id]` (`EventSummaryScreen`, `EventSummaryContent`, `useEventSummary`, `useOpenEvent`), amb `TopBar` «Esdeveniments», targeta de vidre i barra d'accions sòlida i arrodonida com la de les sortides. El mapa, la llista i el recordatori hi naveguen; `EventSheet` només serveix sortides. Ajustos de la persona: més espai entre l'hora de fi i el lloc, menys entre fotos i barra. Correcció: la sala de xat oberta des del resum torna al resum (`?from=summary`), no a la llista de sales que la pestanya guardava.
- TDD: cada tasca té els commits `test:` abans dels `feat:`/`fix:`.

## Decisions preses

Totes les va prendre la persona, que és qui decideix el disseny.

- Es treballa sobre el resum (`EventSheet`) i no sobre la fitxa tècnica `/events/[id]`.
- Només es mostren les fotos associades i qui les ha pujat; les publicacions de text no surten. Tocar una foto l'amplia en un visor, amb el nom de qui l'ha pujat.
- Sense foto gran a dalt «per ara». Secció de fotos al final, miniatures amb scroll lateral i el «+» fix a la dreta.
- Es treuen del resum la categoria, «Actiu ara», les històries, el feed i els punts de trobada (el mateix que Sortides; la ruta `/meeting-points` es manté).
- Etiquetes curtes a la barra i telescopi dibuixat en SVG per a Zones.
- La barra passa a dues files quan no hi caben les etiquetes (en lloc de scroll lateral o lletra reduïda).
- Pàgina completa i no hoja (T9): decisió de la persona, perquè la hoja deixava veure el text de sota. Cabuda en una sola PR, amb la capçalera fixa fora del scroll.
- Es retiren dins aquesta US els quatre components sense ús.
- No hi ha ADR nova: no canvia l'arquitectura; la descripció és a [[frontend]], secció «Resum de l'esdeveniment (TG-950)».

## Deute explícit

- **Review de la PR (2026-12-16):** s'esborren `PostItem` (amb els seus tests), `PhotoVote`, `usePhotoVotes` i `PostModerationListener`; l'esdeveniment del resum passa a `gcTime: Infinity` (test `test:` abans del `fix:`); i queda decidit i escrit a [[frontend]] que no hi ha pujada d'històries ni vot de la millor foto al detall. **Cal una US nova per reubicar la pujada d'històries.** Cap d'aquests canvis s'ha executat en local (la persona ho va prohibir): ho valida la CI.
- Les històries (`StoryBubble`, `StoryViewer`, `useStories`) les reutilitza el feed de l'inici (TG-948, de l'Oriol), que va obligar a recuperar les claus `stories.row.*` en fusionar `develop`.
- El botó de xat de les sortides té el mateix problema d'historial de pestanya que tenia el resum (enrere porta a la llista de sales); no s'ha tocat.
- Un esdeveniment de la llista (fins a 90 dies) fora dels 30 dies del mapa no es pot recuperar en recarregar la pàgina del resum.
- La ruta `/meeting-points` i `features/meeting-points` no tenen entrada des del resum.
- L'`onEndReached` del carrusel només es torna a disparar quan el contingut canvia de mida: amb pocs resultats i una pàgina següent sense fotos pot quedar alguna foto sense carregar.
- El listener d'Escape del visor és redundant amb `onRequestClose` del `Modal`.

## Verificació

- Tests: la suite completa del frontend és verda (469 suites, 6452 tests); `tsc` i eslint surten nets.
- Cobertura del codi nou (abans de T9): 100 % de línies a `EventActionBar`, `TelescopeIcon`, `EventSheet`, `EventPhotoCarousel`, `PhotoViewerModal` i `NewPostModal` (mínim exigit: 90 %). Mutants: 215 abans de T9; ni la cobertura ni el recompte de mutants de T9 s'han mesurat en local: ho valida la CI de la PR (decisió de la persona).
- Revisions de `reviewer-arquitectura`: dues, cap troballa crítica oberta.
- Pendent de comprovar a mà: veure la pàgina del resum a la web (mòbil i escriptori).

## Canvis al vault

- [[frontend]]: secció «Resum de l'esdeveniment (TG-950)» (pàgina, d'on surt l'esdeveniment, barra, fotos) i correccions a mapa, llista, estrella, publicacions, històries, sortides, zones, recordatori i calendari.
- [[model-de-domini]]: referència al component de fotos.
- Nota d'error: [[2026-12-15-tg-950-peticio-doble-al-final-del-carrusel]].
- Aquesta nota de sessió.

## Pendent / següents passos

- [x] Decidir què fer amb el codi sense ús (review de la PR, 2026-12-16).
- [ ] Obrir la US per reubicar la pujada d'històries.
- [ ] Obrir la PR des de `feature/TG-950-detall-esdeveniment` cap a `develop`, quan la persona ho demani.
- [ ] Revisió per una persona que no sigui l'autora i CI verda.
- [ ] Tancar les subtasques de Taiga (TG-955 a TG-958 i TG-960 a TG-964) i passar la US a «Ready for test».

## US de Taiga

- TG-950, amb les tasques TG-955, TG-956, TG-957, TG-958, TG-960, TG-961, TG-962, TG-963 i TG-964.
