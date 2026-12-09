---
titol: "Sessió 2026-12-03: imatges de les publicacions, app (TG-96, PR 2 de 2)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-96"]
font: "Taiga: US TG-96 i tasques #830-#831; decisions de Manel (03/12/2026); frontend/src/features/posts, frontend/app.json, frontend/locales"
etiquetes: [sessio, sprint-3, publicacions, imatges, frontend]
---

# Sessió 2026-12-03 · Imatges de les publicacions, app (TG-96)

## Objectiu

Segona PR de TG-96, apilada sobre la del backend ([[2026-12-03-tg-96-imatges-backend]]): adjuntar una foto a una publicació nova i mostrar-la.

## Què s'ha fet

- Dependència `expo-image-picker` 58.0.10 (la del SDK 58, versió fixada) i el seu *plugin* a `app.json`: permís de fotos amb text propi, sense càmera ni micròfon.
- `createPost(eventId, text, image?)`: amb foto, formulari *multipart*; sense, JSON com abans.
- `postImage.ts`: `pickPostImage` (galeria, límit de 5 MB, nom i tipus per defecte) i `mediaUrl` (només `/media/` sobre l'origen de l'API).
- `PostForm` (només en crear): «Afegeix una foto», miniatura i «Treu la foto»; la foto es buida en publicar i es conserva si el servidor la rebutja.
- `PostItem`: la foto sota el text, a amplada completa, amb text alternatiu.
- Textos ca/es/en del formulari, de la foto i dels errors `INVALID_IMAGE`, `IMAGE_TOO_LARGE` i `MEDIA_UNAVAILABLE`.
- Verificació en local: 3.511 tests del frontend, typecheck i lint; `expo config` resol el *plugin*; Stryker instrumenta 115 mutants (per sota del límit de 400; el resultat, a la CI).

## Decisions preses

Decisions de Manel (03/12/2026):

- Només galeria, sense càmera.
- Botó i miniatura al formulari; la foto només en crear.
- La foto sota el text, a amplada completa, sense ampliar-la.
- Text alternatiu genèric «Foto de la publicació de <autora>»: el backend no en desa cap descripció.

## Canvis al vault

- [[frontend]]: dades i foto de les publicacions.

## Pendent / següents passos

- [ ] Provar-ho a mà al mòbil (Android) i al web: triar, treure i publicar una foto, i veure-la a la llista.
- [ ] Aprovació dels textos dels errors nous (catàleg de `gestio-errors`).

## US de Taiga

- TG-96
