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

## Primera ronda de review (02/12/2026)

Decisions preses amb el responsable de la US:

- El llistat mostra subscripcions, publicacions i sortides, sense l'activitat de xat per esdeveniment (el criteri 2 no la demana).
- Els usuaris són només els comptes actius no esborrats; l'activitat compta totes les files, sigui quin sigui l'estat del compte de l'autor. El xat directe entra al total de missatges.
- Ordre: de l'inici més tardà al més primerenc. «7 dies» i «30 dies» són dies sencers en UTC, avui inclòs, a totes les xifres (`UsageWindows`).
- Sense límit de peticions ni índexs nous (vegeu [[api#Supervisió del panell (TG-79)]]).

Canvis: un sol càlcul de mètriques alhora per worker; cursor massa llarg com a `SUPERVISION_INVALID_CURSOR`; tests nous (sortides amb i sense esdeveniment, xat de sala i directe, autor suspès, límits exactes de la setmana, empat d'inici, filtre amb cursor, límit per defecte, compte suspès o esborrat, base de dades i Redis caiguts, hora en una altra zona); al panell, etiquetes amb la mètrica, error de la pàgina següent amb reintent, seccions sòlides, filtres que baixen de línia (`GelSegmented` amb `wrap`) i anunci del nombre de resultats.

## Segona ronda de review (02/12/2026)

- **Criteri 2:** cada fila del llistat mostra també la data de final (un interval d'inici a final en UTC, o una sola data si l'esdeveniment és instantani) i la font traduïda.
- **Períodes:** «30 dies» i «90 dies» del filtre són avui i 29 (o 89) dies més, igual que «últims 30 dies» de les mètriques.
- **Criteri 3, «registres nous per setmana»:** es mostra com a registres dels últims 7 i 30 dies (dies UTC), no com una sèrie setmana a setmana: les gràfiques històriques són fora d'abast de la US.

## Tercera ronda de review (02/12/2026)

- **Dates del llistat:** es comparen els instants, no el text formatat. Un interval dins del mateix minut (per exemple, 21:00:05–21:00:45) es mostra amb els segons i conserva la data final; només un esdeveniment instantani mostra una sola data. La lògica és a `eventDates.ts`, amb tests propis i un de la pantalla.
- **Merge de develop:** la taula `event_chat_rooms` ara és `chat_rooms` (TG-668); el test d'integració de les mètriques hi insereix la sala.

## Quarta ronda de review (03/12/2026)

- **Lock de les mètriques sense estat global (ADR-0017):** el lock del single-flight es crea al lifespan (`app.state.supervision_metrics_lock`) i la dependència l'injecta al servei, com el de les condicions del cel (TG-69). Tests: els serveis de peticions concurrents el comparteixen i dues aplicacions no.
- **Error en tornar a carregar la llista:** si falla un refetch de la primera pàgina amb esdeveniments a la pantalla, la llista es queda amb l'error i un botó per reintentar (només si l'error és transitori). Tests dels dos casos.
- **Dades personals al vault:** les rondes de review ja no porten noms.
- **Merge de develop:** la secció de denúncies (TG-80) és la primera del panell i la de supervisió, la segona.

## Pendent

- Aprovar a la review els textos dels codis `SUPERVISION_INVALID_CURSOR` i `SUPERVISION_INVALID_RANGE`.
- Fora d'abast: gràfiques històriques, gestió d'usuaris (TG-78) i denúncies (TG-80).
