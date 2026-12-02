---
titol: "Sessió 2026-12-02: implementació de TG-71 i especificació de TG-54"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-71", "TG-54", "TG-72"]
font: "Taiga: US TG-71 (tasques #721-#726) i TG-54 (tasques #806-#811); decisions de Manel (02/12/2026); codi a backend/app/*/observation_zones/"
etiquetes: [sessio, sprint-3, zones-observacio, asteroides]
---

# Sessió 2026-12-02 · TG-71 (puntuació de zones) i especificació de TG-54

## Objectiu

Implementar TG-71, desbloquejada per la fusió de TG-69 (PR 187, 01/12/2026), perquè la pantalla de zones de Raquel (TG-72) tingui l'endpoint real abans del 4/12; i especificar TG-54 (asteroides), assignada a Manel el mateix dia.

## Què s'ha fet

- **TG-71** (branca `feature/TG-71-puntuacio-de-zones`), amb TDD estricte:
  - Domini: `recommendation_score`, `RecommendedZone` i `rank_zones` a `app/domain/observation_zones/models.py`, amb tests de propietats (hypothesis).
  - Aplicació: `ZoneRecommendationService` (una consulta `find_within` i `SkyConditionsService` de TG-69: una sola crida a Open-Meteo, cap si no hi ha zones).
  - Infraestructura: `GET /api/observation-zones/recommended` (router, `RecommendedZoneResponse`, provider), OpenAPI i `schema.d.ts` regenerats.
  - Tests: unitaris del router, integració amb PostGIS i Redis reals i Open-Meteo simulat, i el test de contracte (schemathesis) amb el 422 de `at` declarat.
  - Vault: [[contracte-zones-recomanades]], [[api#Zones d'observació recomanades (TG-71)]] i [[model-de-domini#Zona d'observació (implementat al backend)]].
- **TG-54** especificada a Taiga i passada a Ready, amb les tasques #806-#811.

## Decisions preses

Cap ADR nova: la fórmula ja era a la US (Manel, 30/11/2026).

- La puntuació s'arrodoneix cap amunt a partir de 0,5, no amb el `round()` de Python (Manel, 02/12/2026).
- L'endpoint també respon 403 si el compte està suspès o esborrat, igual que `meeting-points` (Manel, 02/12/2026). Cal avisar-ne Raquel.
- Els textos ca/es/en de `WEATHER_UNAVAILABLE` i `OBSERVATION_TIME_OUT_OF_RANGE` ja hi eren (TG-72), així que no es dupliquen.
- TG-54: dades de CNEOS CAD + Sentry de JPL (no NeoWs), endpoint propi i públic, només backend, «trajectòria» entesa com les dades de l'aproximació, 30 dies i ≤ 0,05 ua per defecte, cache de 6 h (CAD) i 24 h (Sentry). PR proposada per al 10/12, pendent que la confirmi Simona.

## Canvis al vault

- Nota nova [[contracte-zones-recomanades]] i enllaç a [[00-index]].
- [[api]] i [[model-de-domini]] actualitzades.
- Errors: [[2026-12-02-tg-71-puntuacio-esperada-mal-calculada]] i [[2026-12-02-tg-71-openapi-exportat-amb-crlf]].

## Pendent / següents passos

- [ ] Obrir la PR de TG-71 cap a `develop` (data límit: 4/12) i avisar Raquel del contracte definitiu (403 i redondeig).
- [ ] Revisió d'una altra persona, CI verda i Quality Gate de SonarQube Cloud.
- [ ] Proposar la issue perquè `export_openapi` escrigui sempre LF.
- [ ] Implementar TG-54 després de TG-71.

## US de Taiga

- TG-71
- TG-54
