---
titol: "Contracte de les zones d'observació recomanades"
tipus: arquitectura
estat: vigent
data: "2026-12-02"
us: ["TG-71", "TG-72", "TG-69", "TG-70"]
font: "Taiga TG-71 (contracte acordat amb Raquel per a TG-72, 30/11/2026; redondeig i 403 decidits per Manel, 02/12/2026); codi a backend/app/infrastructure/observation_zones/router.py i schemas.py"
etiquetes: [arquitectura, contracte, zones-observacio, api]
---

# Contracte de les zones d'observació recomanades

Contracte entre el backend (TG-71) i la pantalla de zones de l'app (TG-72, Raquel). Qualsevol canvi s'avisa a Raquel i es reflecteix aquí, a la US i a l'OpenAPI ([[api#Zones d'observació recomanades (TG-71)]]).

## Petició

`GET /api/observation-zones/recommended`: **privat**, amb `Authorization: Bearer <token>`, com `GET /api/meeting-points`.

| Paràmetre | Tipus | Obligatori | Regles |
|---|---|---|---|
| `lat` | nombre | sí | −90..90 |
| `lon` | nombre | sí | −180..180 |
| `radius_km` | nombre | no | (0, 500]; per defecte 100 |
| `at` | data i hora ISO 8601 amb zona | no | de l'hora actual a ara + 15 dies; per defecte, ara. L'app hi passa l'inici de l'esdeveniment |

## Resposta 200

Array JSON ordenat per `recommendation_score` descendent; empat per `distance_km` ascendent i després per `id`. Cap camp no és mai `null`. Sense zones dins del radi: `[]`.

| Camp | Tipus | Regles |
|---|---|---|
| `id` | UUID | UUIDv7 de la zona |
| `name` | text | no buit |
| `latitude`, `longitude` | nombre | WGS 84 |
| `distance_km` | nombre | ≥ 0 |
| `cloud_coverage` | enter | 0–100, % de cel cobert a l'hora més propera a `at` |
| `light_pollution` | text | `low` (Bortle 1–3), `medium` (4–5) o `high` (6–9) |
| `recommendation_score` | enter | 0–100, com més alt, millor |

## Puntuació

```
recommendation_score = round(0,50 · (100 − cloud_coverage)
                           + 0,35 · (9 − bortle) / 8 · 100
                           + 0,15 · (1 − distance_km / radius_km) · 100)
```

Arrodonida cap amunt a partir de 0,5 (62,5 → 63, com `Math.round`, no el redondeig al parell de Python) i limitada a 0..100. Pesos fixos al domini (decisions de Manel, 30/11/2026 i 02/12/2026).

## Errors (problem+json, [[0018-errors-rfc-9457-amb-codis-estables|ADR-0018]])

| Estat | `code` | Quan |
|---|---|---|
| 401 | `INVALID_SESSION` | Sense sessió o amb sessió invàlida o revocada |
| 403 | `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED` | Compte suspès o esborrat (com a `meeting-points`; afegit el 02/12/2026) |
| 422 | `VALIDATION_ERROR` | `lat`/`lon` absents o fora de rang, `radius_km` ≤ 0 o > 500, `at` que no és una data; amb l'error per camp |
| 422 | `OBSERVATION_TIME_OUT_OF_RANGE` | `at` anterior a l'hora actual, posterior a ara + 15 dies o sense zona horària; no es crida Open-Meteo |
| 429 | `RATE_LIMITED` | Límit del proxy ([[nginx-proxy-manager]]) |
| 503 | `WEATHER_UNAVAILABLE` | Open-Meteo falla i no hi ha cap previsió desada ([[0037-fonts-de-meteorologia-i-contaminacio-luminica|ADR-0037]]) |
| 503 | `SESSION_UNAVAILABLE` | No es pot comprovar la sessió |

## Eficiència

Una petició fa una sola consulta de proximitat a PostgreSQL (`ST_DWithin` sobre l'índex) i com a màxim una crida a Open-Meteo per a totes les zones; si no hi ha zones dins del radi, cap. La previsió es desa a [[redis]] ([[serveis-externs#Meteorologia i contaminació lumínica (TG-69)]]).
