---
titol: "Sessió 2026-11-30: tancament de TG-343, especificació de TG-69 i TG-71 i implementació de TG-69"
tipus: sessio
estat: vigent
data: "2026-11-30"
us: ["TG-343", "TG-69", "TG-71", "TG-72", "TG-77"]
font: "Taiga: US TG-343, TG-69 i TG-71, tasques #348, #349 i #715-#726, issue #705; contracte provisional de Raquel per a TG-71 ↔ TG-72 (30/11/2026); decisions de Manel i dates de la Scrum Master, Simona (30/11/2026)"
etiquetes: [sessio, sprint-3, google-oauth, zones-observacio, meteorologia, open-meteo]
---

# Sessió 2026-11-30 · TG-343, especificació de TG-69 i TG-71 i implementació de TG-69

## Objectiu

Començar l'Sprint 3 (30/11–18/12/2026): tancar TG-343, especificar les US de Manel (TG-69 i TG-71) i implementar TG-69, que desbloqueja TG-71 i, amb ella, la pantalla de zones de Raquel (TG-72).

## Què s'ha fet

- **TG-343:** a producció, `/`, `/privacy` i `/terms` responen 200 i `static.conf` i `rate-limit.conf` tornen a ser a l'Advanced de NPM. Manel ha omplert el Branding de Google Auth Platform (correu de suport `perseida.fib@gmail.com`, que s'ha hagut d'afegir al projecte de Google Cloud i triar entrant amb aquest compte) i ha publicat l'app a «In production». Un compte que no era de test passa la pantalla de consentiment. #348 i #349 tancades i TG-343 a Done.
- **Bug del panell d'admin (issue #705, Simona, relacionada amb TG-77):** el login amb Google a `https://perseida.duckdns.org:40431/admin/` torna a `/oauth/callback` en lloc de `/admin/oauth/callback` i el backend respon 404. `getGoogleRedirectUri()` no té en compte `experiments.baseUrl`.
- **Especificació:** TG-69 i TG-71 amb criteris d'acceptació, contracte de `GET /api/observation-zones/recommended`, fórmula de puntuació i subtasques (#715-#720 i #721-#726). Resposta al contracte provisional de Raquel.
- **TG-69** a `feature/TG-69-previsio-nuvols-i-bortle` (TDD, cada `feat:` després del seu `test:`):
  - Domini: `bortle_class` (1–9) a `ObservationZone`, `LightPollution`, `CloudForecast`, `check_observation_time` i port `CloudForecastSource`.
  - `OpenMeteoCloudForecastClient` i `OpenMeteoSettings` (`OPEN_METEO_URL`).
  - `SkyConditionsService` amb cache d'1 h, última previsió bona de 24 h i pausa de 15 min.
  - Columna `bortle_class`, migració `0e12f3af5139_add_observation_zone_bortle_class`, loader i repositori.
  - Classes de Bortle llegides per Manel al visor de lightpollutionmap.info (World Atlas 2015).

## Decisions preses

- [[0037-fonts-de-meteorologia-i-contaminacio-luminica]]: Open-Meteo per als núvols, classe de Bortle fixa per zona, horitzó d'ara + 15 dies i 503 `WEATHER_UNAVAILABLE` sense cap previsió desada.
- Puntuació de TG-71: 50 % cel net, 35 % foscor i 15 % proximitat (Manel).
- Dates fixades per la Scrum Master, Simona: PR de TG-69 l'1/12 i de TG-71 el 4/12.
- Review d'oorbea a la PR #187 (1/12): lock compartit perquè les peticions concurrents facin una sola crida a Open-Meteo i 10 s per a tota la crida, no per fase (Manel). La PR passa a l'[[0037-fonts-de-meteorologia-i-contaminacio-luminica|ADR-0037]] perquè develop ja tenia l'ADR-0036.

## Canvis al vault

- Nova [[0037-fonts-de-meteorologia-i-contaminacio-luminica]] i enllaç a l'índex.
- [[serveis-externs]], [[redis]], [[postgres]] i [[model-de-domini]] amb Open-Meteo, les claus `cache:weather:*`, la columna `bortle_class` i el model de la previsió.
- Catàleg de codis de la skill `gestio-errors`: `OBSERVATION_ZONE_BORTLE_INVALID`, `OBSERVATION_TIME_OUT_OF_RANGE` i `WEATHER_UNAVAILABLE` (els textos ca/es/en de les dues últimes, a TG-71).

## Pendent / següents passos

- [ ] Obrir la PR de TG-69 i que la CI hi passi els tests d'integració (PostgreSQL i Redis), que en local no es poden executar.
- [ ] TG-71: endpoint, puntuació i textos dels errors (el client d'Open-Meteo ja és al `lifespan` i `SkyConditionsServiceDep` a `infrastructure/observation_zones/dependencies.py`, review de la PR #187).
- [ ] Issue #705 (Simona): corregir el redirect del panell i afegir `https://perseida.duckdns.org:40431/admin/oauth/callback` al client web de Google Cloud.

## US de Taiga

- TG-343, TG-69, TG-71 (relacionades: TG-72, TG-77)
