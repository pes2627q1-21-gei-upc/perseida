---
titol: "TG-858: els errors de les publicacions no s'anunciaven al lector de pantalla"
tipus: error-testing
estat: corregit
data: "2026-12-13"
us: ["TG-858", "TG-67"]
font: "Review de la PR 286 (TG-67)"
fase: review
capa: frontend
regressio: "frontend/src/features/posts/components/ (tests «reads ... out on Android and iOS too (TG-858)»)"
commit: "18c9ad14"
llico: skill
etiquetes: [error-testing, frontend, accessibilitat]
---

# TG-858: els errors de les publicacions no s'anunciaven al lector de pantalla

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Els errors de votar una foto, publicar o editar, carregar la pàgina següent i esborrar no es llegien a Android ni a iOS (WCAG 4.1.3).

## Causa

Només tenien `accessibilityRole="alert"`, que no anuncia res a iOS ni crea cap regió viva a Android. És la mateixa causa que a [[2026-11-22-tg-352-llista-buida-sense-anunci-ios]].

## Correcció

`useAnnounceOnIos` i `accessibilityLiveRegion="polite"` a `PhotoVote`, `PostForm`, `EventPosts` i `PostItem`.

La review va trobar un segon cas: en reintentar la pàgina següent, TanStack Query conserva l'error, el text no canviava i el segon fracàs no s'anunciava. Ara el missatge s'amaga mentre es reintenta (test «reads the next page failure out again when the retry fails too»).

La review de la PR 305 en va trobar un tercer: l'error del camp de text de `PostForm` (buit o massa llarg) tenia regió viva però no s'anunciava a iOS. Ara també passa per `useAnnounceOnIos` (tests «reads a text error ... out on iOS»).

## Test de regressió

Un test «reads ... out on Android and iOS too (TG-858)» per component: `PostForm.test.tsx`, `PostItem.test.tsx`, `EventPosts.test.tsx` i `EventPosts.votes.test.tsx`.

## Lliçó

Causa repetida: la checklist d'accessibilitat de `frontend-component` demana ara les dues coses per a cada missatge dinàmic.
