---
titol: "Sessió 2026-12-02: producció sense llançaments a /api/events/upcoming (TG-737)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-737"]
font: "Issue TG-737 a Taiga; branca feature/TG-737-llancaments-upcoming-produccio"
etiquetes: [sessio, backend, events]
---

# Sessió 2026-12-02 · Producció sense llançaments a `/api/events/upcoming`

## Objectiu

Trobar per què `/api/events/upcoming` de producció només retornava la Gemínides i cap llançament, i corregir-ho (tercer pendent de TG-670).

## Què s'ha fet

- **Diagnòstic:** (1) `curl` a `/api/events/upcoming?days=30` de producció: 75 llançaments, així que el símptoma ja no es reproduïa; (2) `curl` a LL2: 200, font viva; (3) lectura de `EventService._refresh_source` i `LaunchLibraryEventSource.fetch`, d'on surt el defecte; (4) test amb `respx` que el reprodueix. No hi ha logs de producció: no se sap quina va ser la primera fallida de LL2.
- **Causa:** una crida fallida (transitòria) + `fetch()` que, dins l'hora següent, retornava `[]` com a èxit; el servei ho marcava com a fresc 1 h i no reintentava. Detall a [[2026-12-02-tg-737-test-fixava-exit-buit-despres-de-fallida]].
- **Correcció:** dins l'hora, després d'una fallida, la font no crida LL2 però torna a llançar l'error (`launch_library.py`); el servei la marca com a fallida 15 min. TDD: `test:` abans del `fix:`.

## Decisions preses

Cap ADR nova. Es manté la protecció de quota (15 crides/h) i no s'afegeixen reintents.

## Canvis al vault

- [[serveis-externs]]: frescor i fallides de Launch Library 2.
- Error: [[2026-12-02-tg-737-test-fixava-exit-buit-despres-de-fallida]].

## Pendent / següents passos

- [ ] PR a `develop` aprovada per una persona que no sigui l'autora; CI i SonarQube.
- [ ] Mirar els logs del servidor si es vol saber la causa de la fallida original.
- [ ] `test_tg70_c5_main_loads_the_file_in_one_transaction_and_disposes` falla en local per falta de variables d'entorn (`DatabaseSettings`); no té relació amb aquesta US.
- [ ] Tancar TG-737 a Taiga quan es fusioni.

## US de Taiga

- TG-737
