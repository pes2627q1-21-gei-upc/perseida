---
titol: "Resolució de conflictes del stack TG-867"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-867"]
font: "Conversa sobre les PR #320 i #321; `origin/develop` a e9737721d; rebase de les branques del stack"
etiquetes: [sessio, tg-867, git]
---

# Sessió 2026-12-14 · Rebase del stack TG-867

## Objectiu

Eliminar els conflictes de squash and merge de les PR #320 i #321 i comprovar els comentaris de review pendents.

## Què s'ha fet

- Rebasada `feature/TG-867-layout-filtres` sobre `develop` fins a `e9737721d`; el conflicte a `obsidian_vault/arquitectura/frontend.md` s'ha resolt preservant les referències TG-865 i TG-867 i la documentació dels controls del mapa.
- Rebasada `feature/TG-867-favorits-mapa` en cascada sobre la branca inferior; les converses de #320 i #321 s'han revisat i les respostes de l'autor cobreixen els punts plantejats.
- La PR #321 continua amb una review `CHANGES_REQUESTED`; no s'han marcat fils com a resolts.

## Decisions preses

- Es conserva l'ordre de les capes i dels commits del stack.
- No s'han executat proves locals, tal com ha demanat la persona; la CI de GitHub s'ha de comprovar després del push.

## Canvis al vault

- [[frontend]]

## Pendent / següents passos

- [ ] Publicar les dues branques amb force-with-lease, autoritzat per la persona.
- [ ] Comprovar els checks de CI de les PR #320 i #321.

## US de Taiga

- TG-867
