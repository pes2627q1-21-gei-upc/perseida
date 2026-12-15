---
titol: "Sessió 2026-12-15 · TG-942 fitxa d'esdeveniment"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-942"]
font: "Issue #942 de Taiga; commits de la branca feature/TG-942-fitxa-esdeveniment"
etiquetes: [sessio, frontend]
---

# Sessió 2026-12-15 · TG-942 fitxa d'esdeveniment

## Objectiu

Que les targetes de dades tècniques no tallin el text i que la pantalla s'entengui.

## Què s'ha fet

- `InstrumentCard`: cos amb `minWidth: 0` i text de la lectura amb `wordBreak: 'break-word'`.
- Títol de la pantalla «Detalls de l'esdeveniment» i subtítol nou `events.details.subtitle` (ca, es, en).
- Test en vermell abans (`test:`) i després el `fix:`.

## Decisions preses

Cap ADR. Textos aprovats per la persona. El botó del full («Fitxa tècnica») i els textos de càrrega no canvien.

## Canvis al vault

- [[2026-12-15-tg-942-targeta-talla-paraula-llarga]]

## Pendent / següents passos

- [ ] Comprovar al web (455 px) que «Government/Top Secret» ja no es talla.
- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-942
