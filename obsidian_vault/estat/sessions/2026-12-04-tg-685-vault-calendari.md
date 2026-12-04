---
titol: "Sessió 2026-12-04: vault i DoD de l'exportació al calendari (TG-685)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-76"]
font: "Tasca #685 de Taiga; revisió del codi de les tasques #680 a #684; execució de ruff, mypy, pytest, eslint, tsc i jest"
etiquetes: [sessio, vault, events, calendari]
---

# Sessió 2026-12-04 · Vault i DoD de l'exportació al calendari (TG-685)

## Objectiu

Revisar què quedava de la US TG-76 i tancar la tasca #685 (6/6, vault i DoD). Les tasques #680 a #684 ja tenien codi i tests comitats.

## Què s'ha fet

- **Revisió:** les tasques #680 a #684 compleixen els criteris 1 a 12 segons el codi llegit (port, servei, adaptador, endpoint, OpenAPI, lliurament i botó). Només faltava la documentació.
- **Vault:** secció «Exportació al calendari (TG-76)» a [[contracte-esdeveniments]], secció i fila d'estat a [[api]], i secció «Afegeix al calendari (TG-76)» a [[frontend]].
- **Verificació local:** `ruff` i `mypy` nets; `pytest` unitari d'`events` en verd (186 tests) i còpia de l'OpenAPI al dia; `eslint` i `tsc` nets; `jest` de `features/events` i `shared/i18n` en verd (493 tests).

## Decisions preses

- La ruta `GET /api/events/{event_id}/calendar.ics` i el `DTEND` d'una hora per als instantanis passen de provisionals a definitius (confirmat per la persona). Cap ADR nova.
- No s'ha tocat [[serveis-externs]]: `icalendar` és una llibreria local, no un servei extern.

## Pendent / següents passos

- [ ] Els tests d'integració de l'API no s'han executat en aquesta sessió (cal PostgreSQL i Redis); ho valida la CI.
- [ ] Mutation testing i `reviewer-arquitectura` sobre el diff complet de la US: no executats en aquesta sessió.
- [ ] Provar al dispositiu Android que el full de compartir llisti el calendari (APK o *build* de desenvolupament).
- [ ] La branca va per darrere de `develop`: cal posar-la al dia abans de la PR.
- [ ] Push, PR, revisió d'una altra persona, CI verda i tancar les subtasques a Taiga.

## US de Taiga

- TG-76 (tasca TG-685, 6/6)
