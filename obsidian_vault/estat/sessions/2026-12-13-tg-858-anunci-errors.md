---
titol: "Sessió 2026-12-13 · TG-858 anunci d'errors"
tipus: sessio
estat: vigent
data: "2026-12-13"
us: ["TG-858"]
font: "Issue TG-858 de Taiga"
etiquetes: [sessio, frontend, accessibilitat]
---

# Sessió 2026-12-13 · TG-858 anunci d'errors

## Objectiu

Que el lector de pantalla anunciï els errors de les publicacions.

## Què s'ha fet

- Anunci a iOS i regió viva a Android per a quatre errors de `features/posts`, amb els tests abans.
- Review de la PR 305: s'anuncia a iOS l'error del camp de text de `PostForm`, amb els tests abans.

## Decisions preses

Cap ADR. S'ha inclòs l'error d'esborrar de `PostItem`, que la issue no citava.

## Canvis al vault

- [[2026-12-13-tg-858-errors-sense-anunci]]

## Pendent / següents passos

- [ ] PR, review d'una altra persona i fusió a `develop`.
- [ ] L'error de la llista (`EventPosts`) i la confirmació d'esborrar (`PostItem`) tenen regió viva però no s'anuncien a iOS.

## US de Taiga

- TG-858
