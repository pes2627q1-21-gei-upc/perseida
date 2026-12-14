---
titol: "Component: postgres"
tipus: component
estat: vigent
data: "2026-12-04"
us: ["TG-65", "TG-85", "TG-37", "TG-40", "TG-41", "TG-70", "TG-46", "TG-64", "TG-654", "TG-668", "TG-75", "TG-740", "TG-66"]
font: "infra/README.md, backend/README.md, memòria §3.4.2, .env.example; Taiga: backlog (llistat de US, 2026-10-07); Taiga TG-46 (2026-10-22); TG-64, tasques #448 i #450 (persistència del xat, 2026-11-18); TG-654 (client_message_id, 2026-11-19); TG-70, tasques #496 i #498 (zones d'observació, 2026-11-25)"
etiquetes: [component, postgres, postgis, base-de-dades]
---

# postgres

## Responsabilitat

Font de veritat del sistema: guarda tot el que ha de sobreviure entre sessions (usuaris, esdeveniments astronòmics, historial de xat, fites desbloquejades, ràtxes i tokens de dispositiu per a notificacions). L'extensió PostGIS permet consultes de proximitat geogràfica per a la recomanació de zones d'observació i les notificacions basades en ubicació. No fa cache (és feina de [[redis]]).

## Tecnologia i versió

PostgreSQL 18 amb l'extensió PostGIS (versió fixada). Dades al volum `pgdata`. Esquema versionat amb Alembic, que aplica l'[[api]] a l'entrypoint.

## Interfícies

- Qui el crida: [[api]] (accés async via SQLModel/SQLAlchemy).
- A qui crida: ningú.

## Configuració

Variables de `.env.example`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`. Els valors mai es versionen. Veure `.env.example`.

## Taules

| Taula | Contingut | Restriccions | Migració | US |
|---|---|---|---|---|
| `apod` | APOD rebuts de la NASA: `id` (UUIDv7), `apod_date`, `title`, `explanation`, `media_type`, `media_url`, `copyright` (opcional) | `pk_apod`, `uq_apod_apod_date` (una fila per data), `ck_apod_media_type` (`image`/`video`) | `8b892a8ae4b4_create_apod` | TG-46 |
| `chat_rooms` (abans `event_chat_rooms`) | Sala de xat d'un esdeveniment o d'una sortida: `id` (UUIDv7), `event_id` (nullable), `outing_id` (nullable), `created_at` | `uq_chat_rooms_event_id` i `uq_chat_rooms_outing_id` (una sala per objectiu; també serveixen les cerques), FK a `astronomical_events` i a `outings` totes dues `ON DELETE CASCADE`, `ck_chat_rooms_exactly_one_target` (`(event_id IS NOT NULL) <> (outing_id IS NOT NULL)`). El `downgrade` esborra les sales de sortida i els seus missatges | `b3e9a6d2c581_create_chat`, `c9a4e7d1b538_generalize_chat_rooms` | TG-450, TG-668 |
| `outings` | Sortides d'observació: `id` (UUIDv7), `author_id`, `event_id` (nullable), `title`, `description`, `starts_at`, `ends_at`, `latitude`, `longitude`, `place_name` i `place_address` (nullable, tots dos o cap; TG-661), `created_at`, `updated_at`, `hidden_at` (nul·la; ocultat per moderació en revisar-ne una denúncia, TG-740) | FK a `users` `ON DELETE RESTRICT` i a `astronomical_events` `ON DELETE SET NULL`, `ck_outings_ends_not_before_starts`, `ck_outings_latitude_range`, `ck_outings_longitude_range`, `ck_outings_title_not_empty`, `ck_outings_place_all_or_none`, `ck_outings_place_name_not_empty`, índexs `(event_id, starts_at)`, `(author_id, starts_at)` i `starts_at` | `87a5c21fe4eb_create_outings`, `a1c4e9b27d03_add_outing_place`, `c4d7e2a9f740_add_hidden_at_to_reportable_content` | TG-629, TG-661, TG-740 |
| `outing_participants` | Qui participa en una sortida: `outing_id`, `user_id`, `joined_at` (`now()`). L'autora hi és des de la creació; la migració hi insereix l'autora de les sortides existents | `pk_outing_participants` `(outing_id, user_id)`, FK a `outings` i a `users` `ON DELETE CASCADE`, índex `ix_outing_participants_user_id` (per a la cascada en esborrar un usuari) | `b7d3f1a9c205_create_outing_participants` | TG-668, [[0038-xat-per-sortida-sala-generalitzada-i-participants]] |
| `chat_messages` | Missatges de les sales: `id` (UUIDv7), `room_id`, `author_id`, `text`, `sent_at`, `client_message_id`, `hidden_at` (nul·la; ocultat per moderació en revisar-ne una denúncia, TG-740) | FK a la sala i a `users` `ON DELETE CASCADE`, `ck_chat_messages_text_length`, índex `(room_id, sent_at DESC, id DESC)`, `UNIQUE(author_id, client_message_id)` | `b3e9a6d2c581_create_chat`, `e7a3c5b9d104_add_chat_client_message_id`, `c4d7e2a9f740_add_hidden_at_to_reportable_content` | TG-450, TG-654, TG-740 |
| `observation_zones` | Zones d'observació: `id` (UUIDv7), `name`, `latitude`, `longitude`, `bortle_class` (`SMALLINT`, 1–9, TG-69), `created_at`, `updated_at` | `ck_observation_zones_latitude_range`, `ck_observation_zones_longitude_range`, `ck_observation_zones_bortle_class_range`, índex GiST `ix_observation_zones_location` sobre `(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography)` (la mateixa expressió que `astronomical_events`, TG-50) | `5b8d2f6e9a14_create_observation_zones`, `0e12f3af5139_add_observation_zone_bortle_class` | TG-70, TG-69 |
| `direct_conversations` | Conversa entre dues persones: parella ordenada `user_a_id < user_b_id`, `created_at`, marques de lectura | `pair_ordered`, `uq_direct_conversations_pair`, índex per `user_b_id` | `a65d1ec70001_direct_chat` | TG-65 |
| `direct_messages` | Missatges directes: `id`, `conversation_id`, `sender_id`, `text`, `sent_at`, `client_message_id`, `hidden_at` (nul·la; ocultat per moderació en revisar-ne una denúncia, TG-740) | `text_not_empty`, `UNIQUE(sender_id, client_message_id)`, índex d'historial per conversa | `a65d1ec70001_direct_chat`, `c4d7e2a9f740_add_hidden_at_to_reportable_content` | TG-65, TG-740 |
| `posts` | Publicacions de la comunitat d'un esdeveniment: `id` (UUIDv7), `event_id`, `user_id`, `text` (1–1000), `created_at`, `edited_at` (nullable), `hidden_at` (nul·la; ocultat per moderació en revisar-ne una denúncia, TG-740) | FK a `astronomical_events` i a `users` `ON DELETE CASCADE`, `ck_posts_post_text_length`, índexs `(event_id, created_at DESC, id DESC)` i `user_id` | `d5f8e2a3b104_create_posts`, `c4d7e2a9f740_add_hidden_at_to_reportable_content` | TG-740 |
| `user_blocks` | Bloquejos direccionals entre usuaris | `not_self` | `a65d1ec70001_direct_chat` | TG-65 |
| `notification_preferences` | Preferències de notificació, una per usuari: `categories`, `lead_times` i els interruptors `new_followers`, `photo_votes`, `daily_image`, `direct_messages` | `UNIQUE (user_id)` i FK `ON DELETE CASCADE` a `users` | `c2d8f4a7b910_notification_switches` (interruptors) | TG-74, TG-864 |
| `daily_image_notices` | Dies en què ja s'ha avisat de la imatge del dia: `day` (PK) i `created_at` | La clau primària fa atòmica la reserva del dia | `d9a1c3e5f7b2_add_daily_image_notices` | TG-864, [[0051-avisos-socials-i-de-la-imatge-del-dia]] |
| `event_notification_deliveries` | Registre dels recordatoris tractats: `id` (UUIDv7), `user_id`, `event_id`, `lead_time` (`1h`, `1d`, `7d`), `status` (`sent`, `skipped`, `failed`), `created_at` | `UNIQUE (user_id, event_id, lead_time)` (fa atòmic el `claim`), FK a `users` i `astronomical_events` `ON DELETE CASCADE`, `CHECK` de `lead_time` i `status`, índex `ix_event_notification_deliveries_event_id` | `e5a2c8f1b7d3_create_event_notification_deliveries` | TG-75, [[0040-recordatoris-d-esdeveniments-amb-el-planificador]] |
| `posts`, `outings` (columnes de TG-66) | `posts.updated_at` (NOT NULL; el backfill és `COALESCE(edited_at, created_at)`), `posts.client_id` i `outings.client_id` (UUID, nullable) | `uq_posts_user_id (user_id, client_id)` i `uq_outings_author_id (author_id, client_id)`: els NULL no col·lideixen. El `downgrade` treu les tres columnes i les dues restriccions | `f3c6a9d2e481_add_lww_and_client_id` | TG-66, [[0011-client-offline-sqlite-last-write-wins]] |
| `direct_message_outbox` | Intent de difusió durable, una fila per missatge: `message_id`, `origin`, `delivered_at`, `attempts` | PK i FK a `direct_messages` `ON DELETE CASCADE`; índex parcial `ix_direct_message_outbox_pending (attempts, message_id) WHERE delivered_at IS NULL` | `a65d1ec70002_direct_outbox`, `a65d1ec70003_outbox_attempts` | TG-65, [[0034-outbox-xat-directe]] |

Segueix [[0023-convencions-del-model-de-dades]]: clau `uuid` generada per `uuidv7()` i `media_type` com a `VARCHAR` amb `CHECK`. El model és `ApodTable` (`app/infrastructure/persistence/apod_table.py`), d'infraestructura; l'entitat `Apod` del domini continua sent Pydantic pura ([[0016-ports-i-entitats-riques-al-domini]]). `SqlApodRepository` desa amb `ON CONFLICT (apod_date) DO NOTHING`: si la data ja hi és, es queda la primera fila. Si la NASA cau, `latest(until)` dona l'últim APOD desat per servir-lo com a APOD d'avui ([[serveis-externs]]).

## Zones d'observació: càrrega inicial

La taula `observation_zones` s'omple amb 9 zones de Catalunya (TG-70, criteri 5). Són al fitxer editable `backend/app/infrastructure/observation_zones/zones.json`, dins d'`app/` perquè el Dockerfile ja el copia a la imatge.

- **Com es carrega:** `backend/entrypoint.sh` executa `python -m app.infrastructure.observation_zones.load_zones` després d'`alembic upgrade head`, a cada arrencada i només si `RUN_MIGRATIONS` no és `false`. La càrrega és idempotent: `INSERT ... ON CONFLICT (id) DO UPDATE` de nom, coordenades i classe de Bortle (TG-69). La migració `add_observation_zone_bortle_class` omple la classe de les 9 zones que ja hi havia ([[0037-fonts-de-meteorologia-i-contaminacio-luminica]]). Una migració de seed no serveix, perquè només s'executa una vegada i les zones afegides més endavant al fitxer no arribarien a la BD.
- **Validació:** `read_zones` construeix cada entrada amb les entitats del domini; una edició fora de rang fa fallar la càrrega en lloc de deixar dades brutes. El test `test_zones_file.py` valida el fitxer real (ids uuid7 únics, noms únics, font https, dins de Catalunya).
- **Font:** coordenades de la infotaula de la Viquipèdia en català (CC BY-SA), amb l'URL de cada zona al camp `source_url` del JSON. No hi ha columna de font a la BD.
- **Criteri de selecció:** segell Starlight del Montsec, Pirineu i Aigüestortes, muntanyes de Prades i Montsant, i la ruta d'observatoris de femturisme.cat. Abast: Catalunya.
- **Afegir una zona:** afegeix una entrada al JSON amb un uuid7 nou, `name`, `latitude`, `longitude` i `source_url`, i desplega. Corregir el nom o les coordenades d'una zona existent l'actualitza.
- **Treure una zona del JSON no l'esborra de la BD**, a propòsit, per evitar esborrats accidentals.

> [!warning] Precisió de les coordenades
> Pujalt té només 2 decimals (uns 1 km). Saldes, Prades i La Morera de Montsant són el poble, no el punt d'observació. El Garraf té més contaminació lumínica que la resta.

## Decisions relacionades

- [[0006-postgresql-postgis-font-de-veritat]]
- [[0005-redis-nomes-com-a-cache-lazy]]
- [[0002-docker-compose-en-lloc-de-kubernetes]]
- [[0038-xat-per-sortida-sala-generalitzada-i-participants]]
- [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]

## US de Taiga relacionades

- TG-37 (Docker Compose amb cinc serveis)
- TG-40 (PostgreSQL async amb SQLModel)
- TG-41 (Alembic)
- TG-70 (PostGIS i taula `observation_zones`: `SqlObservationZoneRepository.find_within` filtra amb `ST_DWithin` sobre l'expressió indexada, perquè sigui un `Index Cond`, i ordena per `ST_Distance`; vegeu [[model-de-domini#Zona d'observació (implementat al backend)]])
- TG-46 (taula `apod`)
- TG-448 i TG-450 (taules del xat d'esdeveniment, [[model-de-domini#Persistència del xat]] i [[chat]])
- TG-75 (`event_notification_deliveries`, [[0040-recordatoris-d-esdeveniments-amb-el-planificador]])
- TG-668 (`outing_participants` i generalització de `chat_rooms`, [[0038-xat-per-sortida-sala-generalitzada-i-participants]])

## Estat d'implementació

implementat

> [!note] Abast validat
> TG-40 incorpora la configuració, l'engine i les sessions asíncrones de SQLModel/SQLAlchemy. TG-41 incorpora Alembic amb migracions asíncrones i activa PostGIS amb una migració reversible. La prova d'integració amb PostgreSQL/PostGIS real s'ha executat localment i passa; la suite completa passa amb 224 tests i 5 omesos. La validació dins del contenidor queda pendent de la infraestructura de la TG-36.

> [!note]
> El CD fa un `pg_dump -Fc` abans de migrar (si hi ha migracions pendents) i abans de cada `alembic downgrade`, a la mateixa VM; la restauració és manual ([[0035-copies-de-seguretat-de-postgresql-al-cd]]). No hi ha còpies periòdiques ni fora de la VM (limitació acceptada, vegeu [[arquitectura-fisica]]).

## Enllaços

- [[arquitectura-fisica]], [[model-de-domini]], [[backend-hexagonal]]
- [[api]], [[redis]]
