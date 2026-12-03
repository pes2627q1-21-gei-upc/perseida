---
titol: "Sessió 2026-12-01: denúncies de contingut, cua del panell i acció a l'app (TG-80, PR 2 i 3 de 3)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-80"]
font: "Taiga TG-80 (subtasques TG-733, TG-734, TG-735 i TG-736); branques feature/TG-80-cua-panell i feature/TG-80-denunciar-app; revisions del subagent reviewer-arquitectura"
etiquetes: [sessio, frontend, moderacio, accessibilitat]
---

# Sessió 2026-12-01 · Denúncies: cua del panell i acció «Denunciar» a l'app

Continuació de [[2026-12-01-tg-80-denuncies-backend]] (PR 1).

## Objectiu

PR 2: la cua de denúncies al panell d'administració. PR 3: l'acció «Denunciar» a l'app (publicacions, sortides, xat d'esdeveniment i xat directe) i el vault.

## Què s'ha fet

- **PR 2** (`feature/TG-80-cua-panell`, des de la PR 1): client i hooks (`useReportsQueue`, `useResolveReport`), `ReportsQueue` amb filtres d'estat i tipus, paginació, resoldre i estats de càrrega, buit i error; ruta `/panel/reports` i targeta «Denúncies»; claus `admin.reports.*` i `errors.*` en ca, es i en. Stryker (157 mutants): 90,57 %.
- **Correccions de la revisió de la PR 2** (WCAG 2.2 AA): contrast del títol i dels avisos (superfície `glassSolid`), anell de focus als components compartits `QuietButton`, `GelChip` i `GelSegmented`, anunci i focus en resoldre, nom accessible dels botons de resoldre, filtre de tipus amb alternar i la cua es torna a demanar també si resoldre falla.
- **PR 3** (`feature/TG-80-denunciar-app`, des de la PR 2): `createReport`, `useReportContent`, `ReportDialog`, `ContentMenu`, `ConfirmDialog` ampliat i integració a `PostItem`, `OutingDetailScreen`, `MessageBubble` i `DirectConversationScreen`. Catàleg de codis de `gestio-errors` actualitzat (`.agents` i `.claude`).
- **Correccions de la revisió de la PR 3:** el menú no surt mentre no se sap qui és la sessió, el «⋯» del xat s'amaga del lector de pantalla (l'acció `report` el cobreix), la bombolla només és `Pressable` si és denunciable, panell del menú opac, contingut del diàleg desplaçable.
- TDD estricte a les tres PR. La review de la PR #202 hi va trobar dos desordres ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]): el test del focus del camp de detalls anava després del codi, i `feat(chat)` deixava en vermell dos tests de la bombolla fins al `test(chat)` següent. Es van corregir el 03/12 reordenant els commits: ara `f266f077` va abans de `4279bb87` i `80641342` abans de `ad579e1d` (vegeu [[2026-12-02-tg-80-rebre-review-stack]]).

## Decisions preses

Cap ADR nova (un port i un adaptador seguint [[0016-ports-i-entitats-riques-al-domini]] i [[0018-errors-rfc-9457-amb-codis-estables]]). Decisions de la persona:

- L'anell de focus es posa als components compartits, no només a `reports`.
- El filtre de tipus de la cua són xips amb alternar, sense «Totes».
- Els errors en resoldre són una alerta inline: no hi ha cap component Toast al repo.
- El «⋯» del xat és visible però amagat del lector de pantalla.

## Canvis al vault

- [[model-de-domini]]: secció «Denúncia de contingut (implementat)».
- [[api]]: secció «Denúncies de contingut (TG-80)» amb els 3 endpoints i els codis d'error.
- [[frontend]]: seccions «Denúncies: cua del panell» i «Denúncies: acció “Denunciar” a l'app».
- Registre d'error: [[2026-12-01-tg-80-resolucio-concurrent-sense-compare-and-set]].

## Pendent / següents passos

- [ ] Límit d'escriptura per usuària a `POST /api/reports` (com els posts, TG-645): decidit no afegir-lo a TG-80; crear una US de seguiment si es vol.
- [ ] Prova manual amb VoiceOver i TalkBack: el focus de retorn en tancar el diàleg, l'acció «Denunciar» i l'anunci de l'avís; també el contrast real als quatre temes i el «⋯» sota la bombolla.
- [ ] Deute: ~~els motius són `GelChip` amb rol `checkbox`~~ (resolt a [[2026-12-02-tg-80-rebre-review-stack]]); `GelButton` no té anell de focus; `formatEventDateTime` hauria de passar a `shared`; `retryOnceIfTransient` està copiat a cinc hooks.
- [ ] Obrir la pila amb `gh stack`, PR cap a `develop` i aprovació d'una persona que no sigui l'autora (vegeu [[pr-apilades-amb-gh-stack]]).
- [ ] Passar les subtasques a Ready for test i tancar-les a Taiga; TG-729 encara és en In progress.

## US de Taiga

- TG-80 (tasques TG-733, TG-734, TG-735 i TG-736)
