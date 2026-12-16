---
titol: "TG-95: conflictes amb develop"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-95"]
font: "PR #256; fusió d'origin/develop a feature/TG-95-traduccio-panell"
etiquetes: [sessio, frontend]
---

# Sessió 2026-12-08 · TG-95: conflictes amb develop

## Objectiu

Resoldre els conflictes de la PR #256 amb `develop`.

## Què s'ha fet

- `GlassPanel`: es conserven les dues propietats, `clip` (TG-95) i `solid` (TG-833).
- [[frontend]]: units els camps `us` i `font` de les dues branques.
- Tests de Jest relacionats amb els fitxers en conflicte: 156 suites i 2623 tests en verd.
- `tsc` local només falla a `e2e/admin/` i `playwright.config.ts` perquè `@playwright/test` no està instal·lat en aquesta màquina.

## Decisions preses

Cap.

## Canvis al vault

- [[frontend]]

## Pendent / següents passos

- [ ] Comprovar la CI de la PR #256 després del push.

## US de Taiga

- TG-95
