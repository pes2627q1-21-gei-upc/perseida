---
titol: "TG-943 · Publicació primer, esdeveniment després (opcional)"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-943"]
font: "Issue TG-943 de Taiga"
etiquetes: [sessio, frontend, feed, posts, accessibilitat]
---

# Sessió 2026-12-15 · TG-943 Publicació primer, esdeveniment després

## Objectiu

Reordenar el modal «Nueva publicación» del feed: primer el text («Tu publicación», 0/1000), després el botó ample «Añadir una foto», després «Vincular a un evento (opcional)» amb un desplegable «Ningún evento seleccionado», i «Publicar» al final. Abans el modal obria amb una llista de píndoles amb tots els esdeveniments i el formulari quedava avall.

## Què s'ha fet

- `EventSelect` nou (`features/posts/components`): camp amb fletxa que obre una llista desplaçable sota seu, amb «Ningún evento» i els esdeveniments (radiogroup). Sense modal dins del modal ni dependències noves.
- `PostForm`: prop opcional `children` entre la foto i els botons. En mode create, el botó de foto passa a ser ample sota el comptador (també a `EventPosts`); en edit no hi és.
- `NewPostModal`: treu les píndoles i usa `PostForm` amb `EventSelect` com a `children`. El submit no canvia.
- Clau nova `feed.compose.noEventSelected` a ca/es/en.
- Correccions de la review (`reviewer-arquitectura`):
  - Nom accessible del botó: «Vincular a un evento (opcional): valor».
  - Escape al web: el `Modal` de react-native-web tanca amb `keyup` a `document`; `EventSelect` escolta `keyup` en captura a `window` i atura la propagació, perquè una sola pulsació no tanqui també el modal i es perdi el text.
  - En tancar la llista, el focus torna al botó fora del web.
- Ajustos visuals: més espai al voltant del desplegable i padding al cos del `ScrollView` perquè no es talli en quadrat la llum del `GelButton`.
- TDD: commits `test:` abans dels `feat:` i `fix:`.

## Decisions preses

- Llista inline (no modal) i botó de foto ample a tots els formularis de creació (decidit per la persona).
- Sense preselecció d'esdeveniment ni gest d'escapament natiu (`onAccessibilityEscape`).
- Duplicació de `Option` amb `outings/components/EventField.tsx` acceptada com a deute (decidit per la persona).

## Deute explícit

- `Option` d'`EventSelect` i d'`EventField` són gairebé iguals: extreure un `RadioOption` compartit.
- Navegació amb fletxes dins el desplegable (ara Tab + Enter).
- El desplegable no mostra càrrega ni error si `useMapEvents` falla (ja passava amb les píndoles).

## Canvis al vault

- Aquesta nota de sessió.

## Pendent / següents passos

- Obrir la PR des de `feature/TG-943-publicacio-primer` cap a `develop`, quan la persona ho demani.
- Revisió per una persona que no sigui l'autora i CI verda.

## US de Taiga

- TG-943
