---
titol: "Sessió 2026-12-01: supervisió d'esdeveniments i mètriques d'ús al panell (TG-79, tasques #751-#759)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-79"]
font: "Taiga: TG-79 i tasques #751-#759; TG-77 (panell d'administració i require_role)"
etiquetes: [sessio, backend, frontend, admin, metriques]
---

# Sessió 2026-12-01 · Supervisió d'esdeveniments i mètriques d'ús (TG-79)

## Objectiu

Donar als administradors i moderadors una secció del panell amb les mètriques d'ús de la plataforma i el llistat dels esdeveniments publicats amb la seva activitat.

## Què s'ha fet

- **Domini i aplicació (#751-#753):** nou mòdul `supervision`. `UsageMetrics`, `SupervisedEvent` i `EventFilter` (rang de dies UTC; un rang invertit és `SUPERVISION_INVALID_RANGE`). `SupervisionService` desa les mètriques 5 minuts a Redis (`get_or_load`) i pagina el llistat per cursor (`SUPERVISION_INVALID_CURSOR`). Les categories es mantenen dins del mòdul i un test comprova que coincideixen amb `EventCategory`.
- **Repositori (#752, #753):** `SqlSupervisionRepository` compta sobre les taules d'altres features (només a infraestructura). Usuaris: comptes `active` no esborrats; actius = inici de sessió o ratxa en el període. Llistat amb subconsultes correlacionades de subscripcions, publicacions i sortides, ordre `starts_at` i `id` descendents.
- **Endpoints (#754):** `GET /api/admin/metrics` i `GET /api/admin/events`, amb `require_role(ADMIN, MODERATOR)`. Contracte nou d'import-linter: la supervisió no importa cap altra feature. OpenAPI i `schema.d.ts` regenerats.
- **Panell (#755-#758):** secció «Supervisió» a `PANEL_SECTIONS` i ruta `/panel/supervision`, amb el panell de mètriques i el llistat filtrable per categoria i període, «Carrega'n més», estats de càrrega, error i llista buida, i textos en ca/es/en.
- **Proves:** unitàries del domini, el servei i el router (401, 403 `INSUFFICIENT_ROLE`, 200 per a admin i moderador, 422 amb els codis); integració del repositori contra PostgreSQL dins d'una transacció que es desfà, comparant les mètriques abans i després d'inserir files conegudes; al frontend, crides, períodes i la pantalla sencera.
- **Prova a la web:** amb el backend local i un usuari `admin`, la secció mostra les mètriques i el llistat, i els filtres funcionen.

## Pendent

- Aprovar a la review els textos dels codis `SUPERVISION_INVALID_CURSOR` i `SUPERVISION_INVALID_RANGE`.
- Fora d'abast: gràfiques històriques, gestió d'usuaris (TG-78) i denúncies (TG-80).
