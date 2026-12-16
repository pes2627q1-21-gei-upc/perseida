---
titol: "Sessió TG-971: publicar històries des del resum i botons «+» al costat de les fotos"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-971"]
font: "Issue #971 de Taiga i pla aprovat per Raquel"
etiquetes: [sessio, frontend, posts, stories, bugfix]
---

# Sessió 2026-12-16 · Històries i botó «+» del resum (TG-971)

## Objectiu

Issue #971: després de TG-950 el resum de l'esdeveniment ja no permetia publicar històries, i el botó «+» de «Publicacions de l'esdeveniment» quedava lluny de les fotos.

## Causa

- TG-950 va esborrar `EventStories.tsx`, l'únic component que feia servir `useCreateStory` i `pickPostImage`.
- La llista de fotos tenia `flex: 1`: amb poques fotos empenyia el «+» a la vora dreta de la targeta.

## Canvi

- `EventPhotoCarousel.tsx`: botó de càmera al costat del «+» (`stories.row.addLabel`) amb el flux antic (`pickPostImage` + `useCreateStory`, error `IMAGE_TOO_LARGE`, anunci iOS, estat ocupat).
- La llista és `flexGrow: 0, flexShrink: 1`: els botons segueixen l'última foto i, amb moltes, la llista fa scroll.
- TDD: `test:` (a658c0a1, 4d8ad68c) abans del `feat:` (ce16df5d). Tests a `EventPhotoCarousel.story.test.tsx` i `EventPhotoCarousel.test.tsx`.

## Verificació

- Jest de `src/features/posts`: 389 tests en verd; cobertura d'`EventPhotoCarousel.tsx` 96,6 % de línies. ESLint i `tsc --noEmit` nets.
- Chrome a 390 px, esdeveniment amb 1 foto: llista 96 px; «+» a 8 px de la foto; tot dins la targeta (327 px).

## Pendent

- Prova manual de publicar una història (no feta: cal sessió i servidor amb moderació).
- Les bombolles i `StoryViewer` continuen sense lloc al resum (deute de TG-950).
