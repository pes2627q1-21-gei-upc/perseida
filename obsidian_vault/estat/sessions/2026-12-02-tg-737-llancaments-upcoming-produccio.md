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

- **Diagnòstic:** a producció l'endpoint ja retorna 75 llançaments i Launch Library 2 respon 200; el símptoma era transitori i no es pot confirmar què va fallar (no hi ha logs).
- **Defecte trobat:** després d'una crida fallida, `LaunchLibraryEventSource.fetch()` retornava `[]` com a èxit durant 1 h i el servei ho marcava com a fresc.
- **Correcció:** dins l'hora, després d'una fallida, la font torna a llançar l'error (`launch_library.py`). TDD: `test:` abans del `fix:`.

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
