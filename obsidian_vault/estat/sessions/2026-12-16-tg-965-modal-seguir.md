---
titol: "Sessió 2026-12-16 · TG-965 modal de seguir"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-965"]
font: "Issue #965 de Taiga; commits de la branca feature/TG-965-modal-seguir"
etiquetes: [sessio, frontend]
---

# Sessió 2026-12-16 · TG-965 modal de seguir

## Objectiu

Que el botó «Deixa de seguir» del modal de seguir un usuari es vegi bé, sense tocar res més.

## Què s'ha fet

- Causa: el botó anava dins d'un `GlassPanel` propi i el full de `UserQuickCard` ja és de vidre; vidre dins de vidre, amb un requadre fosc i una resplendor blava.
- `FollowButton`: prop opcional `onGlass`; si és `true`, el botó no afegeix cap panell. Sense la prop (perfil) no canvia res.
- `UserQuickCard` passa `onGlass`.
- Test en vermell abans (`test:`) i després el `fix:`.

## Decisions preses

Cap ADR. Només el botó «Deixa de seguir»; l'espaiat i els botons «Veure perfil» i «Tanca» queden com estaven (decisió de la persona).

## Canvis al vault

Cap.

## Pendent / següents passos

- [ ] Comprovar-ho al web i a Android (contrast del botó sobre el vidre del full).
- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-965
