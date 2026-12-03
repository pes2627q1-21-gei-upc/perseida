---
titol: "Sessió 2026-12-02: tancament de les incidències de producció TG-670 i TG-727"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-670", "TG-727"]
font: "Issues TG-670 i TG-727 a Taiga; PR 178 i PR 186 de GitHub; branca feature/TG-727-vault-spotwise"
etiquetes: [sessio, infra, cd, spotwise]
---

# Sessió 2026-12-02 · Tancament de TG-670 i TG-727

## Objectiu

Acabar dues incidències de producció que ja tenien el codi fusionat a `develop`.

## Què s'ha fet

- **TG-670** (`GET /api/events` donava 301 sense el port NAT): la correcció a producció es va fer a mà i la documentació de la pestanya *Advanced* d'NPM i el smoke test del CD ja eren a `develop` (PR 178). El pendent de la Gemínides sense llançaments es segueix a TG-737. Issue tancada a Taiga.
- **TG-727** (punts de trobada amb 503 perquè el servidor no arriba a Spotwise pel port NAT): el CD ja renderitza `SPOTWISE_URL` (PR 186). Només faltava el vault: [[contracte-spotwise]] ara diu que a producció s'usa l'adreça privada de la VM de Spotwise i per què. Issue a *Ready for test* a Taiga.

## Decisions preses

Cap ADR nova. Decisió de la persona: TG-727 queda a *Ready for test* fins que es comprovin els criteris després del proper desplegament a `main`.

## Canvis al vault

- [[contracte-spotwise]]: URL base de producció i secció de configuració (TG-727).

## Pendent / següents passos

- [ ] PR de `feature/TG-727-vault-spotwise` cap a `develop`, aprovada per una persona que no sigui l'autora.
- [ ] Després del proper release a `main`: comprovar que el smoke test de `GET /api/events` del CD surt verd (TG-670).
- [ ] Després del mateix release: `GET /api/meeting-points` amb sessió dona 200 amb espais reals i els logs de l'`api` no mostren `MEETING_POINTS_UNAVAILABLE`; llavors tancar TG-727.

## US de Taiga

- TG-670
- TG-727
