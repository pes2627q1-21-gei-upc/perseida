---
titol: "Sessió 2026-12-02: seguir un esdeveniment des del mapa (issue #666)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-666"]
font: "Taiga: issue #666 (30/11/2026); decisió de Manel (02/12/2026); codi a frontend/src/features/events/components/"
etiquetes: [sessio, sprint-3, esdeveniments, frontend, subscripcions]
---

# Sessió 2026-12-02 · Seguir un esdeveniment des del mapa (issue #666)

## Objectiu

Resoldre la issue #666 de Taiga: des del mapa no hi havia manera de seguir un esdeveniment ni de deixar-lo de seguir, perquè la fitxa (`EventSheet`) no tenia cap control de subscripció.

## Què s'ha fet

- **Component compartit:** `SubscriptionStar` i `SubscriptionError` (`features/events/components/SubscriptionStar.tsx`), extrets d'`EventRow` sense canviar-ne l'aspecte ni el comportament.
- **Fitxa:** la capçalera d'`EventSheet` té l'estrella al costat del botó de tancar, amb `useMySubscriptions` i `useToggleSubscription`, les mateixes consultes que la llista. Deshabilitada fins que arriben les subscripcions; un error es mostra sota la capçalera, lligat a l'esdeveniment. Surt al mapa i a l'Agenda, al full inferior i al panell lateral; una sortida no en té.
- **Tests:** `EventSheet.subscription.test.tsx` (estat, càrrega, seguir, deixar de seguir, 409, pantalla ampla i sortida), amb `test:` en vermell abans del `feat:`.

## Decisions preses

- Manel tria l'estrella a la capçalera, com a la llista, en lloc d'un botó amb text entre els botons de la fitxa.
- No cal ADR: no canvia l'arquitectura, només reutilitza un control i dues consultes existents.

## Errors trobats

- En vermell, l'API simulada no recordava la subscripció: [[2026-12-02-tg-666-api-simulada-no-recordava-la-subscripcio]].
- Mutants supervivents a l'estrella de la fitxa: [[2026-12-02-tg-666-mutants-de-l-estrella-de-la-fitxa]].
- Review de la PR #218 (Alex, 02/12/2026), atesa el 03/12/2026 amb `test:` en vermell abans de cada `fix:`:
  - a la web l'estrella no deia si l'esdeveniment estava seguit (`aria-pressed`): [[2026-12-03-tg-666-estrella-sense-estat-a-la-web]];
  - la fitxa no deia per què l'estrella estava desactivada si fallaven les subscripcions: [[2026-12-03-tg-666-fitxa-muda-si-fallen-les-subscripcions]];
  - l'error de la fila i el de la fitxa anaven per separat: [[2026-12-03-tg-666-error-de-fila-i-fitxa-desfasats]].
  Les dues primeres notes s'han afegit arran de la mateixa review: la convenció [[retroalimentacio-de-testing]] demana registrar-les.
- Review de la PR #218 (Raquel, 03/12/2026): l'avís de subscripcions no disponibles de la fitxa era un `StatusPanel`, vidre dins de vidre que en pantalla ampla treia alçada al contingut: [[2026-12-03-tg-666-avis-amb-vidre-dins-la-fitxa]].
- Fusió de `develop` (03/12/2026): un test de recordatoris de TG-75 trobava l'avís de subscripcions de la fitxa perquè la seva API simulada no responia `/api/me/subscriptions`: [[2026-12-03-tg-666-test-de-recordatoris-sense-subscripcions]].
- Stryker a la CI (04/12/2026): tres API simulades més del mateix fitxer tampoc no responien les subscripcions i un test fallava segons el temps: [[2026-12-04-tg-666-recordatoris-intermitents-a-stryker]].

## Canvis al vault

- [[frontend]]: l'estrella també és a la fitxa i els dos components compartits; després de la review, `aria-pressed`, l'avís de subscripcions a la fitxa i l'error compartit (`useSubscriptionErrors`); després de la review de Raquel, l'avís en línia a la fitxa.
- [[api]] i [[model-de-domini]]: l'app segueix esdeveniments també des de la fitxa.

## Pendent / següents passos

- [ ] Obrir la PR de la branca `feature/TG-666-subscripcio-des-del-mapa` cap a `develop`.
- [ ] Provar-ho a l'app (mòbil i web ample): no s'ha executat l'app en aquesta sessió.

## US de Taiga

- TG-666 (issue)
