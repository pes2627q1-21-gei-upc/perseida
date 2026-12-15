---
titol: "Sessió 2026-12-15 · TG-938 icones unificats"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-938"]
font: "Issue #938 de Taiga; commits de la branca feature/TG-938-icones-unificats"
etiquetes: [sessio, frontend]
---

# Sessió 2026-12-15 · TG-938 icones unificats

## Objectiu

Que un mateix element tingui la mateixa icona i el mateix aspecte a tota l'app.

## Què s'ha fet

- Auditoria de tots els usos de Phosphor i comparativa abans/després en un artifact; la persona va triar una opció per decisió.
- Esborrar un comentari propi amb `ActionIconButton` en `danger`; `CaretLeft` a l'admin; `X` `md` a `FeedModalShell`; `Plus` en `bold`; `CalendarPlus` en lloc de `CalendarGridIcon` (eliminat); pes `regular` a sis components; mides amb tokens.
- Tests en vermell abans (`test:`) i després els `fix:`.

## Decisions preses

Cap ADR. Regla d'icones a [[frontend]] i a `tokens.md`. `OutingActionBar` manté `QuietButton stacked`; `SignOut` i `Star` conserven els dos usos; `EventHero` i `FollowButton` no es toquen.

## Canvis al vault

- [[frontend]] (secció «Icones: regla d'ús (TG-938)»)

## Pendent / següents passos

- [ ] PR cap a `develop`, review d'una altra persona i fusió.
- [ ] Comprovar a 360 px que `CalendarPlus` queda bé a la barra de la sortida.

## US de Taiga

- TG-938
