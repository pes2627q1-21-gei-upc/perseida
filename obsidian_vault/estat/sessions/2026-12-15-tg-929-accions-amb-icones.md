---
titol: "Sessió 2026-12-15 · TG-929 accions amb icones"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-929"]
font: "US #929 de Taiga; commits de la branca feature/TG-929-accions-amb-icones"
etiquetes: [sessio, frontend, accessibilitat]
---

# Sessió 2026-12-15 · TG-929 accions amb icones

## Objectiu

Canviar els botons de text d'editar, esborrar i denunciar per accions compactes amb icona i etiqueta.

## Què s'ha fet

- `ActionIconButton` (cercle de 32 pt, etiqueta de 11 pt, `danger`), usat a `ContentMenu`, `PostItem` i `StoryViewer`.
- `ContentMenu` és ara una bandera que obre el `ReportDialog` directament; s'eliminen les claus i18n `reports.menu.trigger` i `reports.menu.close`.
- Contrast: l'etiqueta, pintada fora del cercle, fallava sobre el cel de posta (2,33:1 el text primari; `danger` sobre el cel de dia, 3,43:1). Fix: fons `surface.glassSolid` a l'etiqueta (test en vermell abans).

## Decisions preses

Cap ADR. Les sortides pròpies (`OutingDetail`) no adopten el patró encara.

## Canvis al vault

- [[frontend]]

## Pendent / següents passos

- [ ] US posterior: `ActionIconButton` a `OutingDetail` quan es fusioni la seva PR.
- [ ] Comprovar visualment l'etiqueta sobre vidre sòlid al xat i a la sortida als quatre temes.
- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-929
