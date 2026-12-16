---
titol: "Component: api"
tipus: component
estat: vigent
data: "2026-12-14"
us: ["TG-76", "TG-85", "TG-36", "TG-37", "TG-39", "TG-40", "TG-41", "TG-44", "TG-45", "TG-46", "TG-88", "TG-304", "TG-38", "TG-63", "TG-60", "TG-628", "TG-629", "TG-363", "TG-49", "TG-53", "TG-51", "TG-64", "TG-470", "TG-65", "TG-352", "TG-599", "TG-73", "TG-669", "TG-668", "TG-80", "TG-786", "TG-75", "TG-101", "TG-78", "TG-740", "TG-55", "TG-96", "TG-66", "TG-81", "TG-68", "TG-812", "TG-859"]
font: "infra/README.md, backend/Dockerfile, .github/workflows/backend-docker.yml, backend/README.md, memòria §3.4.1, .env.example; Taiga: US TG-44; Taiga: US TG-628; backend/app/infrastructure/api/cors.py (TG-363); Taiga: US TG-53; Taiga: US TG-51; TG-65 i backend/app/infrastructure/direct_chat (23/11/2026); backend/app/infrastructure/api/error_handlers.py (issue TG-599); TG-73 i backend/app/infrastructure/devices (30/11/2026); TG-669 i backend/app/application/users (01/12/2026); TG-668 i ADR-0038 (01/12/2026); TG-786 i backend/app/infrastructure/reports (03/12/2026); TG-75 i ADR-0040 (02/12/2026); TG-78 i backend/app/infrastructure/users/admin_router.py (04/12/2026); TG-740 i backend/app/infrastructure/reports (03/12/2026); TG-55 i ADR-0043 (04/12/2026); TG-96 i ADR-0044 (03/12/2026); TG-81 (#712): DTO, acks, trama moderation.status i frontend/openapi/openapi.json (08/12/2026); TG-81 (#713): client de l'estat de moderació (08/12/2026); TG-68, tasques #836 a #841 i decisions de la persona responsable (07/12/2026), branca feature/TG-68-Publicacions-de-24-hores-backend; TG-812 (#845, ADR-0049, 11/12/2026); TG-859 (#897–#901, feed general, m'agrada i comentaris, 14/12/2026)"
etiquetes: [component, api, fastapi, backend, docker, ghcr]
---

# api

## Responsabilitat

Un únic procés FastAPI que fa tres coses: atén l'API REST de l'app i del panell d'admin, gestiona el xat en temps real per WebSocket (amb pub/sub de Redis) i executa un planificador APScheduler in-process (notificacions programades, reinici de ràtxes diàries, purga de contingut caducat, com les publicacions de 24 h caducades, TG-68). La moderació de publicacions i missatges amb [[moderation]] serà asíncrona, amb cua persistent i revisió humana ([[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]); el client és fet (TG-101) però encara no el fa servir cap funcionalitat. Des de la 3/8 de TG-81, publicacions i missatges es desen `pending` i s'encuen en la mateixa transacció, sense moderació síncrona ([[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]); des de la 5/8 només es difon i es mostra als altres el contingut aprovat (l'autora veu el seu en qualsevol estat), i des de la 6/8 l'API n'exposa l'estat ([[#Estat de moderació a l'API (TG-81, tasca 6/8)]]). No serveix media ni TLS (és feina de [[nginx-proxy-manager]]) i no guarda res essencial a Redis.

## Tecnologia i versió

Python 3.14, FastAPI (async), SQLModel (SQLAlchemy), Alembic, APScheduler, `uv`. Imatge `perseida-api:<git-sha>` publicada a GHCR (`ghcr.io/pes2627q1-21-gei-upc/perseida-api`).

### Contenidorització i empaquetament (TG-36)
- **Multi-stage build**: etapa `builder` amb `uv sync --frozen --no-dev` creant un entorn virtual aïllat a `/app/.venv`, i etapa `runner` neta basada en `python:3.14.9-slim` on s'elimina `pip` i no hi ha eines de compilació.
- **Seguretat**: execució sota usuari no privilegiat `appuser` (UID/GID fix `1001`, shell `/sbin/nologin`, sense home).
- **Entorn**: `PYTHONUNBUFFERED=1` per a emissió immediata de logs a stdout, `PYTHONDONTWRITEBYTECODE=1` i `PATH="/app/.venv/bin:$PATH"`.
- **Pipeline CI/CD**: `.github/workflows/backend-docker.yml` amb Buildx, memòria cau GHA (`mode=max`) i generació d'etiquetes immutables (`sha-XXXXXXX`), de branca (`develop`/`main`/`release/*`) i SemVer (`vX.Y.Z`).

- **Entrypoint i migracions (TG-36, #218)**: l'script `backend/entrypoint.sh` actua com a `ENTRYPOINT` del contenidor; executa automàticament les migracions d'Alembic (`alembic upgrade head`) abans d'iniciar FastAPI/Uvicorn (desactivable amb la variable d'entorn `RUN_MIGRATIONS=false`, emprat per la sonda de rollback del CD a [[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions|ADR-0025]]), i s'atura amb error si la base de dades no és accessible.

Estructura hexagonal: [[backend-hexagonal]].

## Interfícies

- Qui el crida: [[nginx-proxy-manager]] (`proxy_pass`), que rep REST/WSS de l'app Android i del navegador d'admin; Spotwise, per `GET /api/events/active` i `/upcoming` ([[contracte-spotwise]]). El llistat filtrable de l'app és `GET /api/events` (TG-51), públic; filtres i errors a [[contracte-esdeveniments]].
- A qui crida: [[postgres]] (font de veritat), [[redis]] (cache i pub/sub), [[moderation]] (HTTP, previst), NASA, APIs de meteorologia i contaminació lumínica, FCM, i Google (JWKS) ([[serveis-externs]]). Comparteix el volum de media amb nginx-proxy-manager.

## Healthcheck (TG-49)

`GET /api/health` és públic i respon sempre 200 amb `status` i `components` (`ok`/`down`). Comprova `app`, `postgres` (`SELECT 1`), `redis` (`PING`) i `scheduler` si està activat, en paral·lel i amb un límit de 2 s per comprovació: una que tarda més o falla compta com a `down` i l'endpoint no es penja. `status` és `down` només si cau un component crític (`app`, `postgres` o `scheduler`); [[redis]] no ho és, perquè només és cache ([[0005-redis-nomes-com-a-cache-lazy]]). El CD fa rollback si `status` no és `ok` ([[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions]]). Les comprovacions implementen el port `HealthCheck` (propietat `critical`) i el `HealthService` es construeix al lifespan.

## Errors i correlació

Tot error surt com a `application/problem+json` (RFC 9457) amb `code` estable i `correlation_id`; el 500 no exposa detalls interns. Cada resposta porta la capçalera `X-Correlation-ID` (generada amb `uuid4` o reutilitzada si el valor entrant és vàlid). Jerarquia a `app/domain/shared/errors.py` i `app/application/shared/errors.py`; handlers i middleware a `app/infrastructure/api/`. Detall a [[0018-errors-rfc-9457-amb-codis-estables]].

Una excepció no controlada la converteix en el 500 `INTERNAL_ERROR` `UnexpectedErrorMiddleware`, el middleware més intern (TG-599). Starlette respondria el 500 des de `ServerErrorMiddleware`, per fora de tots els middlewares, i el navegador el veuria com un error de xarxa CORS. Així, el 500 torna a passar per CORS, Correlation i Security i l'app en pot llegir el problem+json. Si la resposta ja ha començat (streaming), torna a llançar l'excepció. El handler d'`Exception` de `register_error_handlers` es queda per a les fallades dels middlewares de fora.

## Autenticació i usuaris (TG-44, TG-45)

Valida el token de Google via JWKS i emet una sessió pròpia (dos JWT HS256: *access* 15 min i *refresh* 30 dies), registrada a [[redis]] com a `session:<type>:<jti>` (i indexada per usuari a `user_sessions:<sub>`, amb un `sid` comú a l'access i al refresh) perquè es pugui revocar a l'instant, per sessió o per usuari. Endpoints:

| Endpoint | Què fa |
|---|---|
| `POST /api/auth/google` | Canvia l'`id_token` de Google per una sessió; dona d'alta l'usuari al primer accés (`language` opcional). 401, 403, 409 `EMAIL_ALREADY_REGISTERED`, 503 |
| `POST /api/auth/refresh` | Renova la sessió; el refresh és d'un sol ús |
| `POST /api/auth/logout` | Revoca la sessió sencera pel `sid`; 204 i idempotent |
| `GET /api/users/me` | Perfil de l'usuari autenticat; 401 sense sessió, 403 si el compte és suspès o esborrat |
| `GET /api/users/{user_id}` | Perfil públic d'un usuari (`id`, `display_name`, `avatar_url`, `created_at`; sense correu, idioma ni rol), TG-669. 401 sense sessió, 403 si el compte *de qui fa la crida* és suspès o esborrat (com `/me`), 404 `USER_NOT_FOUND` si l'usuari consultat no existeix o és esborrat, 422 si l'id no és un UUID, 503 |

Els endpoints privats usen `CurrentSessionDep`. L'estat del compte arriba pel port `AccountGateway`, que implementa `UserAccountGateway` sobre [[postgres]] (taules `users` i `user_identities`, [[0023-convencions-del-model-de-dades]]). Format, caducitats, alta concurrent i conseqüències a [[0008-google-oauth2-pkce-jwks-i-sessio-propia]]; guia d'ús a la secció «Authentication» de `backend/README.md`.

## Administració d'usuaris (TG-78)

Tres rutes sota `/api/admin/users`, **només per a `admin`** (`require_role(Role.ADMIN)`). Un `moderator` hi rep 403 `INSUFFICIENT_ROLE`, i un administrador suspès també rep 403 (`ACCOUNT_SUSPENDED`). Regles i servei a [[model-de-domini#Suspensió de comptes (TG-78)]]; pantalla a [[frontend#Gestió d'usuaris (TG-78)]].

| Endpoint | Què fa |
|---|---|
| `GET /api/admin/users` | Pàgina de comptes no esborrats, dels més nous als més antics (`created_at` descendent i després `id`). Paràmetres: `q` (fins a 100 caràcters; cerca parcial sense distingir majúscules a `email` i `display_name`), `status`, `role`, `limit` (1 a 100, per defecte 25) i `cursor`. Resposta `{items, next_cursor}`; mai `google_sub`. 422 `VALIDATION_ERROR` si un paràmetre és fora de rang i 422 `INVALID_USER_CURSOR` si el cursor no l'ha emès l'API |
| `PUT /api/admin/users/{user_id}/suspension` | Cos `{reason}`: text net amb `clean_user_text` ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]), de 1 a 500 caràcters un cop net; no es retalla mai. Suspèn un compte `active`, en tanca les sessions i retorna l'usuari. `suspended_at` i `suspended_by` els posa el servidor; qualsevol altre camp del cos s'ignora. 400 si el cos no es pot llegir |
| `DELETE /api/admin/users/{user_id}/suspension` | Reactiva un compte suspès i retorna l'usuari. Idempotent: si ja és `active`, 200 sense canvis. No restaura sessions |

**Resposta d'un usuari:** `id`, `email`, `display_name`, `avatar_url`, `role`, `status`, `created_at`, `last_login_at` i `suspension` (`reason`, `at`, `by`, `by_display_name`) o `null` si no és suspès. `by_display_name` és el nom de qui va suspendre, perquè el panell no mostri mai un id; és `null` si aquesta persona no en té o s'ha esborrat.

**Errors** (problem+json, [[0018-errors-rfc-9457-amb-codis-estables]]):

| Estat | Codi | Quan |
|---|---|---|
| 401 | `INVALID_SESSION` | sense sessió o sessió revocada |
| 403 | `INSUFFICIENT_ROLE` | el rol no és `admin` |
| 403 | `ACCOUNT_SUSPENDED` / `ACCOUNT_DELETED` | el compte de qui fa la crida és suspès o esborrat |
| 404 | `USER_NOT_FOUND` | el compte no existeix **o és esborrat** (un compte esborrat es tracta com a inexistent; no és un 409) |
| 409 | `CANNOT_SUSPEND_SELF` | un administrador s'intenta suspendre a si mateix |
| 409 | `CANNOT_SUSPEND_ADMIN` | el compte és un altre administrador |
| 409 | `ACCOUNT_ALREADY_SUSPENDED` | ja és suspès; el motiu no canvia |
| 409 | `ACCOUNT_NOT_SUSPENDABLE` | el compte és `banned`, o l'estat ha canviat entremig i el reintent tampoc ha pogut desar |
| 422 | `VALIDATION_ERROR` | `user_id` no és un UUID, o el cos és invàlid o sense motiu (`errors[]` per camp) |
| 422 | `SUSPENSION_REASON_EMPTY` | el motiu no té text visible un cop net |
| 422 | `SUSPENSION_REASON_TOO_LONG` | el motiu supera els 500 caràcters un cop net |
| 503 | `SESSION_UNAVAILABLE` / `DATABASE_UNAVAILABLE` | no es pot comprovar la sessió o la base de dades no respon |

- **Desat condicional:** la suspensió i la reactivació només es desen si l'estat guardat és encara el que s'ha llegit; si ha canviat, es torna a llegir el compte, es reaplica la regla i es reintenta una vegada.
- **Sessions:** en suspendre, s'esborren totes les sessions del compte de Redis ([[0008-google-oauth2-pkce-jwks-i-sessio-propia|ADR-0008]]) i es publica la revocació per pub/sub perquè es tanquin els WebSocket oberts ([[0030-protocol-websocket-i-revocacio-per-pub-sub|ADR-0030]]). Si Redis cau, la resposta continua sent 200 (la suspensió ja és desada), es registra un avís i cada petició protegida rebutja el compte amb 403 `ACCOUNT_SUSPENDED`.
- **Sense memòria cau:** les respostes porten `Cache-Control: no-store`, com tot `/api/admin` (vegeu [[#Seguretat (TG-45)]]).
- Codi a `app/infrastructure/users/admin_router.py` i `app/application/users/admin_user_service.py`; catàleg de codis a la skill `gestio-errors` (`references/cataleg-codis.md`).

**Rendiment conegut:** la taula `users` no té índex per a `created_at` ni per a la cerca (`ILIKE` sobre `email` i `display_name`, sense `pg_trgm`). Amb el volum actual és una cerca seqüencial acceptable; si el nombre de comptes creix, caldria un índex sobre `(created_at, id)` i un d'`pg_trgm` per a `q`. La cerca lliga `q` com a paràmetre i n'escapa `%`, `_` i `\` ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss]]).

**Traça:** cada suspensió i reactivació queda al log estructurat amb l'acció, l'id de qui la fa, l'id de qui la rep i l'hora; sense correu ni motiu ([[0022-logging-json-global-amb-stdlib]]).

## Quiz diari (TG-60)

| Endpoint | Què fa |
|---|---|
| `GET /api/quiz/today` | Pregunta del dia (UTC) en l'idioma demanat o el preferit, sense la solució; inclou el resultat si ja s'ha respost |
| `POST /api/quiz/today/answer` | Desa la resposta i retorna el resultat. 201, 409 `QUIZ_ALREADY_ANSWERED` o `QUIZ_EXPIRED`, 422 `QUIZ_QUESTION_MISMATCH` |

`QuizService` (`app/application/quiz/`) guarda la pregunta del dia a [[redis]] (`cache:quiz:daily:<data>:<idioma>`) fins a mitjanit UTC; el banc i les respostes són a [[postgres]] ([[model-de-domini#Quiz diari (implementat)]]). Contracte a [[contracte-quiz]]; guia a la secció «Daily quiz» de `backend/README.md`.

## Sortides d'observació (TG-629)

Privats, amb sessió; l'usuària s'obté de la sessió com a `GET /api/users/me`, amb els mateixos 401, 403 i 503. Model a [[model-de-domini#Sortida d'observació (implementat)]].

| Endpoint | Què fa |
|---|---|
| `POST /api/outings` | Crea una sortida de la usuària de la sessió. `201` amb la sortida i la capçalera `Location`; `422` si les dades no són vàlides. `place` (`name`, `address`) és opcional: el local recomanat triat |
| `GET /api/outings` | Sortides que encara no han començat, per `starts_at` i `id`, paginades per cursor (TG-644): `limit` (1 a 50, per defecte 20) i `cursor` opac sobre `(starts_at, id)`. Respon `{outings, next_cursor}`; `next_cursor` és `null` a l'última pàgina. Filtres opcionals `event_id` i `mine=true` («les meves sortides», decisió de Raquel, 17/11/2026) |
| `GET /api/outings/{id}` | Detall amb l'autora (`id`, `display_name`, `avatar_url`); `404 OUTING_NOT_FOUND` |
| `GET /api/outings/{id}/calendar.ics` | La sortida com a fitxer iCalendar (títol, dates i lloc, sense descripció), amb sessió (TG-868). Si la sortida acaba quan comença, `DTEND` és l'inici + 1 hora, com als esdeveniments ([[contracte-esdeveniments#Exportació al calendari (TG-76)]]); `403 ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED`, `404 OUTING_NOT_FOUND` |
| `PATCH /api/outings/{id}` | Només l'autora (`403 OUTING_FORBIDDEN`). Canvien només els camps enviats; només `event_id` i `place` poden ser null. Canviar `location` sense `place` esborra el `place` (TG-661) |
| `DELETE /api/outings/{id}` | Només l'autora; `204` |
| `PUT /api/outings/{id}/participation` | Apunta la usuària de la sessió a la sortida (TG-668). Idempotent: `201` si és nova, `200` si ja hi participava (l'autora sempre hi participa); sense cos. `404 OUTING_NOT_FOUND` |
| `DELETE /api/outings/{id}/participation` | Deixa la sortida; idempotent, `204` també si no hi participava. `409 OUTING_AUTHOR_CANNOT_LEAVE` si és l'autora. Anuncia la sala de xat perduda pel canal de revocació. `404 OUTING_NOT_FOUND` |

Tota resposta de sortida porta `is_participant` (si la usuària de la sessió hi participa); `GET /api/outings` el calcula amb una sola consulta per pàgina. Els endpoints de xat d'una sortida són `PUT /api/outings/{outing_id}/chat/room` i `GET /api/outings/{outing_id}/chat/messages` ([[#Xat d'esdeveniment (TG-64)]]; decisió a [[0038-xat-per-sortida-sala-generalitzada-i-participants]]).

Codis de `422`: `VALIDATION_ERROR` (format: rang de la ubicació, data sense zona, camp que no pot ser null), `OUTING_TITLE_EMPTY`, `OUTING_TITLE_TOO_LONG`, `OUTING_DESCRIPTION_TOO_LONG`, `OUTING_PLACE_INVALID`, `OUTING_ENDS_BEFORE_START`, `OUTING_STARTS_IN_PAST` i `OUTING_EVENT_NOT_FOUND`. A la llista, un `limit` fora de 1 a 50 és `VALIDATION_ERROR` i un cursor mal format és `INVALID_CURSOR`, el mateix codi dels posts (TG-644; cap codi nou). La longitud dels textos la mira només el domini, un cop netejats, perquè l'app rebi el codi concret (decisió de Raquel, 17/11/2026).

## Punts de trobada (TG-352)

`GET /api/meeting-points?profile=watch_party|study&lat=&lon=`: privat, amb sessió (mateixos 401, 403 i 503 que `/api/users/me`). Recomana biblioteques i cafeteries a prop de la ubicació que rep (`lat`, `lon`): la de la usuària a la pantalla d'un esdeveniment, o el lloc de la sortida al formulari de sortides (TG-661), amb el servei d'espais de Spotwise ([[contracte-spotwise#Servei consumit per Perseida]]). No està lligat a cap esdeveniment, perquè també el fa servir el formulari de sortides (decisió de Raquel, 22/11/2026).

- `422 VALIDATION_ERROR` si falta un paràmetre, el perfil no existeix o la ubicació és fora de rang.
- `503 MEETING_POINTS_UNAVAILABLE` si Spotwise falla (timeout de 5 s, error de connexió, 4xx, 5xx o resposta il·legible); mai `500`.
- `MeetingPointService` (`app/application/meeting_points/`) desa el resultat a [[redis]] 5 min (`meeting_points:<perfil>:<lat>:<lon>`, coordenades arrodonides a 3 decimals).

## Zones d'observació recomanades (TG-71)

`GET /api/observation-zones/recommended?lat=&lon=&radius_km=&at=`: privat, amb sessió (mateixos 401, 403 i 503 que `/api/users/me`). Torna les zones d'observació dins del radi (per defecte 100 km, màxim 500) amb la nuvolositat a l'hora `at` (per defecte, ara), la contaminació lumínica i la puntuació de recomanació, de la millor a la pitjor. Contracte complet, fórmula i errors: [[contracte-zones-recomanades]].

- `422 VALIDATION_ERROR` si falta `lat`/`lon` o algun paràmetre és fora de rang; `422 OBSERVATION_TIME_OUT_OF_RANGE` si `at` no és entre l'hora actual i ara + 15 dies (sense cridar Open-Meteo).
- `503 WEATHER_UNAVAILABLE` si Open-Meteo falla i no hi ha previsió desada; mai `500`.
- `ZoneRecommendationService` (`app/application/observation_zones/`) fa una consulta `find_within` i demana la nuvolositat a `SkyConditionsService` (TG-69): una sola crida a Open-Meteo per a totes les zones, cap si no n'hi ha. Puntua i ordena al domini (`recommendation_score`, `rank_zones`).

## Asteroides propers (TG-54)

Públics, com els esdeveniments ([[0039-fonts-d-asteroides-propers-cad-i-sentry]]):

- `GET /api/asteroids/close-approaches?days=&max_dist_au=`: aproximacions dels propers `days` dies (1–60, per defecte 30) a `max_dist_au` ua o menys ((0, 0,2], per defecte 0,05), per data i després per distància. Cada element porta `designation`, `approach_at` (UTC), `distance_km`, `distance_min_km`, `distance_max_km`, `distance_lunar`, `velocity_km_s`, `absolute_magnitude` (o `null`) i `impact_risk` (`impact_probability`, `palermo_cumulative`, `palermo_max`, `torino_max`, `potential_impacts`, `years`, `diameter_km`; `null` si l'objecte no és a Sentry o Sentry no respon).
- `GET /api/asteroids/{designation}`: `designation`, `absolute_magnitude`, `impact_risk` i `approaches` (10 anys, 0,2 ua o menys). La designació va codificada (`2026%20WZ4`), com a molt 64 caràcters.
- Errors: `422 VALIDATION_ERROR`, `404 ASTEROID_NOT_FOUND` (detall), `503 ASTEROID_DATA_UNAVAILABLE` (JPL caigut sense còpia) i el `429 RATE_LIMITED` del proxy (zona `asteroids_per_ip`, 600 per minut entre tots els clients, [[nginx-proxy-manager]]). La `designation` de la resposta és la que retorna CAD, sense espais al voltant.

## Seguretat (TG-45)

Cada resposta porta capçaleres de seguretat (`SecurityHeadersMiddleware`: `nosniff`, CSP `default-src 'none'`, `X-Frame-Options`, `no-store` a `/api/auth`, `/api/users` i `/api/admin`, HSTS darrere HTTPS); tot l'accés a dades usa paràmetres lligats i un test d'arquitectura prohibeix SQL fet amb cadenes; les entrades externes (nom, avatar, correu, URL de l'APOD) es netegen i es validen al domini. Regles, estat de les dependències i llista de comprovació a [[seguretat]]; decisió a [[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss]].

CORS (TG-363): `CORSMiddleware` amb orígens explícits, mai `*` (`app/infrastructure/api/cors.py`). Per defecte admet els orígens HTTPS de DuckDNS (`https://perseida.duckdns.org:40431`, `https://perseida.duckdns.org`; mai `http://…:40430`, que *Force SSL* redirigeix i que una pàgina manipulada a la xarxa podria fer servir amb la sessió de l'usuari) i els ports locals d'Expo i de l'API (`8081`, `19006` i `8000` a `localhost`/`127.0.0.1`); `CORS_ALLOWED_ORIGINS` els substitueix i `CORS_ALLOWED_ORIGIN_REGEX` n'hi afegeix. Admet credencials, els mètodes `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` i `HEAD`, les capçaleres `Authorization` i `Content-Type`, i exposa `X-Correlation-ID`. Ordre dels middlewares: Security → Correlation → CORS → `UnexpectedErrorMiddleware` → routers (TG-599). El preflight es respon abans dels routers i porta el correlation id i les capçaleres de seguretat.

## Configuració

Variables de `.env.example` que li afecten: `APP_ENV`, `JWT_SECRET` (mínim 32 caràcters), `GOOGLE_CLIENT_IDS` (llista separada per comes dels clients OAuth: web, Android i iOS), `ACCESS_TOKEN_MINUTES` i `REFRESH_TOKEN_DAYS` (opcionals al backend, 15 i 30; a `infra/.env.example` hi són i el CD les exigeix), `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`, `REDIS_HOST`, `REDIS_PORT`, `SCHEDULER_ENABLED` (per defecte `true`) i `SCHEDULER_TIMEZONE` (per defecte `UTC`; un fus desconegut falla a l'arrencada). El `.env` el renderitza el CD des dels secrets de GitHub; mai es versiona. Veure `.env.example`.

FCM (TG-73): `FCM_CREDENTIALS_JSON` (opcional, secret, JSON del compte de servei en una sola línia; sense ell l'API arrenca igualment, sense push) i `FCM_TIMEOUT_SECONDS` (opcional, 10 s). Detall a [[serveis-externs#FCM]].

APOD (TG-46): `NASA_API_KEY` (obligatòria, secret; sense ella l'API no arrenca; en local val `DEMO_KEY`), i `NASA_CONNECT_TIMEOUT_SECONDS` i `NASA_TIMEOUT_SECONDS` (opcionals, 3 i 10 s). Detall a [[serveis-externs]].

## Decisions relacionades

- [[0003-un-sol-proces-fastapi]]
- [[0004-arquitectura-hexagonal-i-tdd-al-domini]]
- [[0005-redis-nomes-com-a-cache-lazy]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0008-google-oauth2-pkce-jwks-i-sessio-propia]]
- [[0018-errors-rfc-9457-amb-codis-estables]]
- [[0022-logging-json-global-amb-stdlib]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]
- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]
- [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]
- [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]

## Publicacions d'esdeveniment (TG-628)

Publicacions d'esdeveniment (TG-628) i feed general, m'agrada i comentaris (TG-859).

| Endpoint | Què fa |
|---|---|
| `POST /api/posts` | Crea una publicació al feed general, opcionalment vinculada a un esdeveniment (`event_id` opcional): `multipart/form-data` (`text`, `image`, `event_id`, `client_id`) o JSON (TG-859). 201 `PostResponse`, 400, 404 `EVENT_NOT_FOUND`, 413 `IMAGE_TOO_LARGE`, 422 `POST_TEXT_EMPTY`, `POST_TEXT_TOO_LONG`, `INVALID_IMAGE` o `VALIDATION_ERROR`, 429 `RATE_LIMITED`, 503 `MEDIA_UNAVAILABLE` |
| `GET /api/posts` | Feed general de publicacions (amb o sense esdeveniment vinculat), de la més nova a la més antiga, paginat per cursor (`cursor`, `limit` 1–50, per defecte 20; TG-859). De les altres persones només les aprovades; l'autora veu també les seves pendents (`pending_revision` només per a l'autora). Al feed general `votes_count` és `0` i `voted_by_me` és `false`. 422 `INVALID_CURSOR` o `VALIDATION_ERROR` |
| `POST /api/events/{event_id}/posts` | Crea una publicació de la usuària de la sessió: `multipart/form-data` (`text` i `image` opcional, TG-96) o JSON (`{text}`, el que envien les versions de l'app ja instal·lades). 201 amb `image_url`, 404 `EVENT_NOT_FOUND`, 413 `IMAGE_TOO_LARGE`, 422 `POST_TEXT_EMPTY`, `POST_TEXT_TOO_LONG`, `INVALID_IMAGE` o `VALIDATION_ERROR` (també una part de més al formulari), 429 `RATE_LIMITED`, 503 `MEDIA_UNAVAILABLE` |
| `GET /api/events/{event_id}/posts` | Llista paginada per cursor, de la més nova a la més antiga; de les altres persones, només les publicacions aprovades (TG-81). 404 `EVENT_NOT_FOUND`, 422 `INVALID_CURSOR` |
| `PATCH /api/posts/{post_id}` | Edita el text (només l'autora). Una publicació aprovada manté el text publicat i porta el nou a `pending_revision` fins al veredicte (TG-81). 403 `POST_FORBIDDEN`, 404 `POST_NOT_FOUND`, 409 `STALE_WRITE` o `POST_REJECTED`, 422, 429 `RATE_LIMITED` |
| `DELETE /api/posts/{post_id}` | Esborra (només l'autora) la publicació i la seva imatge. 204, 403 `POST_FORBIDDEN`, 404 `POST_NOT_FOUND`, 409 `STALE_WRITE`, 422 si l'identificador no és vàlid, 429 `RATE_LIMITED`, 503 `MEDIA_UNAVAILABLE` si la imatge no es pot esborrar (la publicació es manté) |
| `POST /api/posts/{post_id}/like` | Registra un m'agrada de la usuària de la sessió sobre una publicació aprovada i no oculta (idempotent; TG-859). 200 `{"likes_count", "liked_by_me": true}`, 404 `POST_NOT_FOUND`, 422 `VALIDATION_ERROR`, 429 `RATE_LIMITED` |
| `DELETE /api/posts/{post_id}/like` | Retira el m'agrada de la usuària de la sessió sobre una publicació aprovada i no oculta (idempotent; TG-859). 200 `{"likes_count", "liked_by_me": false}`, 404 `POST_NOT_FOUND`, 422 `VALIDATION_ERROR`, 429 `RATE_LIMITED` |
| `POST /api/posts/{post_id}/comments` | Crea un comentari de text pla (1–500 caràcters, sense moderació ni edició) en una publicació aprovada i no oculta (TG-859). 201 `PostCommentResponse`, 400, 404 `POST_NOT_FOUND`, 422 `COMMENT_TEXT_EMPTY`, `COMMENT_TEXT_TOO_LONG` o `VALIDATION_ERROR`, 429 `RATE_LIMITED` |
| `GET /api/posts/{post_id}/comments` | Llista els comentaris d'una publicació aprovada i no oculta, del més nou al més antic, paginats per cursor (`cursor`, `limit` 1–50, per defecte 20; TG-859). 200 `{"items", "next_cursor"}`, 404 `POST_NOT_FOUND`, 422 `INVALID_CURSOR` o `VALIDATION_ERROR` |
| `DELETE /api/posts/{post_id}/comments/{comment_id}` | Esborra un comentari propi (només l'autora) d'una publicació aprovada i no oculta (TG-859). 204, 403 `COMMENT_FORBIDDEN`, 404 `POST_NOT_FOUND` o `COMMENT_NOT_FOUND`, 422 `VALIDATION_ERROR`, 429 `RATE_LIMITED` |

**`PostResponse` (actualitzat a TG-859):** inclou `event` (`{id, title} | null`), `likes_count`, `liked_by_me` i `comments_count`, a més dels camps anteriors (`id`, `author`, `text`, `created_at`, `edited_at`, `image_url`, `votes_count`, `voted_by_me`, `moderation_status` i `pending_revision`, que només rep l'autora).

**Sessió, moderació, límit d'escriptura i errors:** tots els endpoints demanen sessió obligatòria (`CurrentSessionDep` + `get_profile`: 401 `INVALID_SESSION`, 403 `ACCOUNT_SUSPENDED` / `ACCOUNT_DELETED`, 503 `SESSION_UNAVAILABLE`) i tots els errors surten com a `application/problem+json` (RFC 9457, [[0018-errors-rfc-9457-amb-codis-estables]]). En lectura de publicacions, les pendents o en revisió només són visibles per a l'autora; les interaccions (m'agrada i comentaris) només s'accepten sobre publicacions aprovades i no ocultes (`404 POST_NOT_FOUND`). Els dos endpoints de `/api/events/{event_id}/posts` també poden rebre el 429 `RATE_LIMITED` del proxy (el bloc `/api/events/` de `rate-limit.conf`); a l'API, les escriptures tenen **dues quotes separades** per usuària (TG-645, ampliat a TG-859), cadascuna de 10 operacions per finestra fixa de 60 s (`POSTS_WRITE_RATE_LIMIT`, `POSTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`), comprovades amb `PostWriteRateLimiter` i `RedisSendRateLimiter` que responen 429 `RATE_LIMITED`: una per a la creació, edició i esborrat de publicacions (`POST /api/posts`, `POST /api/events/{event_id}/posts`, `PATCH` i `DELETE /api/posts/{post_id}`, clau `ratelimit:posts:{user_id}`) i una altra d'independent per a m'agrada i comentaris (`POST`/`DELETE /api/posts/{post_id}/like`, `POST`/`DELETE /api/posts/{post_id}/comments`, clau `ratelimit:post_interactions:{user_id}`). No va al proxy perquè el NAT de la UPC amaga la IP del client i un límit per IP hi seria global (TG-643). Si [[redis]] no respon, deixa passar la petició i en registra un avís ([[0005-redis-nomes-com-a-cache-lazy]]). `RateLimitedError` i el codi `RATE_LIMITED` són a `app.application.shared` perquè els comparteixen el xat i les publicacions. Regles, taules i cursor a [[model-de-domini#Publicacions d'esdeveniment (implementat)]].

**Vot de la millor foto (TG-67):** cada persona té un vot per esdeveniment entre les publicacions amb foto, i totes les respostes de publicacions porten `votes_count` i `voted_by_me` (també el `current` dels 409).

| Endpoint | Comportament |
|---|---|
| `PUT /api/events/{event_id}/photo-vote` | Cos `{post_id}`. Desa el vot de la sessió; si en tenia un altre en l'esdeveniment, s'hi mou. 204, 404 `EVENT_NOT_FOUND` o `POST_NOT_FOUND` (també una publicació oculta), 422 `PHOTO_VOTE_OWN_POST`, `PHOTO_VOTE_NO_IMAGE` o `PHOTO_VOTE_WRONG_EVENT` |
| `DELETE /api/events/{event_id}/photo-vote` | Retira el vot; si no n'hi havia, no fa res. 204, 404 `EVENT_NOT_FOUND` |
| `GET /api/events/{event_id}/best-photo` | `{post}` amb la foto més votada (la més antiga si hi ha empat) i els seus vots, o `{post: null}` si cap no en té. 404 `EVENT_NOT_FOUND` |

Taula `photo_votes` amb clau primària (esdeveniment, usuari), de manera que un vot nou substitueix l'anterior en una sola sentència (`ON CONFLICT DO UPDATE`). Esborrar la publicació, l'esdeveniment o l'usuari n'esborra els vots (`ON DELETE CASCADE`); les publicacions ocultes per moderació conserven les files però no compten. `PhotoVoteService` i `SqlPhotoVoteRepository` són dins del mòdul de publicacions.

**Imatges de les publicacions (TG-96, [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]):** totes les respostes de publicacions porten `image_url`: `/media/posts/<uuid>.jpg` o `.png`, relativa al mateix domini, o `null`. La serveix [[nginx-proxy-manager]] des del volum `media_data`, que l'API munta a `/app/media` (`MEDIA_ROOT`, per defecte `media`). El router llegeix el cos a mà (`_read_new_post`): *multipart* si el `Content-Type` ho diu, si no JSON amb els mateixos errors de validació que abans. L'OpenAPI descriu els dos tipus de cos amb `openapi_extra`. Del formulari només es llegeixen 5 MB + 1 byte de la imatge. El proxy talla els cossos de més de 6 MB amb 413.

## Publicacions de 24 h (TG-68)

| Ruta | Què fa |
|---|---|
| `POST /api/events/{event_id}/stories` | Publica una foto: `multipart/form-data` amb només `image` (cap altra part; un cos JSON dona 422 al camp `image`). 201 amb `id`, `image_url` (`/media/stories/<uuid>.jpg` o `.png`), `author {id, name}`, `created_at`, `expires_at` (+24 h) i `status` (`pending`). 404 `EVENT_NOT_FOUND`, 413 `IMAGE_TOO_LARGE`, 422 `INVALID_IMAGE` o `VALIDATION_ERROR`, 429 `RATE_LIMITED`, 503 `MEDIA_UNAVAILABLE` |
| `GET /api/events/{event_id}/stories` | `200` `{"stories": [...]}`: les visibles per a qui mira (aprovades i no caducades, més les pròpies pendents o en revisió), de la més nova a la més antiga, sense paginació. 404 `EVENT_NOT_FOUND` |
| `DELETE /api/stories/{story_id}` | Esborra (només l'autora) la publicació i el seu fitxer. 204, 403 `FORBIDDEN`, 404 `STORY_NOT_FOUND` (també si ha caducat), 422 si l'identificador no és vàlid, 503 `MEDIA_UNAVAILABLE` |

Tots demanen sessió i tots els errors són `application/problem+json`. El límit de creació per usuària és a l'API (10 cada 60 s, `STORIES_CREATE_RATE_LIMIT` i `STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS`, *fail-open* com a les publicacions); les rutes sota `/api/events/` també tenen el límit del proxy. El proxy no necessita canvis: talla els cossos de més de 6 MB i serveix tot `/media/`. Les caducades les esborra la tasca `stories-purge` del planificador (`STORIES_PURGE_INTERVAL_SECONDS`, 900 per defecte). Regles i taula a [[model-de-domini#Publicacions de 24 h (implementat al backend)]].

## Fitxa d'un esdeveniment (TG-55)

`GET /api/events/{event_id}/details?lang=&lat=&lon=`: públic, sense sessió ([[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]). Torna les dades tècniques de l'esdeveniment i una explicació física curada. `EventResponse` i [[contracte-esdeveniments]] no canvien.

- **Paràmetres:** `lang` (`ca`, `es` o `en`; per defecte `en`), i `lat` (−90 a 90) i `lon` (−180 a 180), que només tenen efecte en els eclipsis solars (la vista des d'aquell lloc) i s'han de donar tots dos.
- **Resposta:** `EventDetailsResponse`, una unió discriminada per `category` (`launch`, `lunar`, `meteor_shower`, `solar`) amb `event_id`, `technical_data` i `explanation` (`title` i `body`, text pla). Tots els camps hi són sempre, nul·lables. `duration` en segons, `obscuration` de 0 a 1. Codi: `schemas.py` i `router.py` de `app/infrastructure/events/`, cas d'ús `EventDetailsService`.
- **Errors:** `404 EVENT_NOT_FOUND` per a un UUID vàlid que no existeix; `422 VALIDATION_ERROR` per a un UUID mal format, si només es dona un de `lat`/`lon` o hi ha un valor fora de rang; `500 INTERNAL_ERROR` si les dades no són de la categoria de l'esdeveniment (error nostre); i `429 RATE_LIMITED` si s'esgota el límit general compartit d'Nginx.
- **Una font que falla no fa fallar la fitxa:** la Lluna fora de les efemèrides, l'USNO caigut o un valor fora de rang surten com a `null` amb un avís i la resposta és 200.
- **Límit de peticions:** té els 600 per minut compartits d'`/api/events` ([[nginx-proxy-manager#Límit de peticions (TG-351)]]) i el client USNO aplica 30 crides sortints per minut amb ràfega de 5 al procés del backend. El límit de quota no depèn de l'IP ni de la query; una resposta de cache no consumeix quota.
- **Privadesa:** la query (`lat`, `lon`) no surt al log d'accés d'uvicorn (filtre `StripEventsQueryFilter` a `app/infrastructure/logging.py`); els logs d'Nginx d'`/api/events` i del handler intern de 429 són desactivats perquè registraven la URI completa. Els avisos de fallada i de cache ometen coordenades i claus.
- **Connexions del `lifespan`:** el calculador lunar, l'adaptador de l'USNO local (amb Redis) i el catàleg d'explicacions són uns únics per procés (`app.state.lunar_calculator`, `solar_eclipse_local` i `explanations`).

## Escriptures sense connexió (TG-66)

Contracte de la cua offline de l'app ([[0011-client-offline-sqlite-last-write-wins|ADR-0011]]):

| Endpoint | Camp nou (opcional) | Efecte |
|---|---|---|
| `POST /api/outings`, `POST /api/events/{event_id}/posts` | `client_id` (UUID) al cos (a les publicacions, també com a camp del formulari *multipart*) | Si es reenvia, retorna el recurs ja creat amb el mateix 201; no se'n crea cap altre |
| `PATCH /api/outings/{id}`, `PATCH /api/posts/{post_id}` | `client_updated_at` (data amb zona) al cos | Last-write-wins |
| `DELETE /api/outings/{id}`, `DELETE /api/posts/{post_id}` | `client_updated_at` com a paràmetre de consulta (sense zona, 422) | Last-write-wins |

- **Last-write-wins:** `t = min(client_updated_at, ara)`. Si l'`updated_at` desat és posterior a `t`, la resposta és **409 `STALE_WRITE`** (`StaleWriteError`) amb l'extensió `current`, que és el recurs amb l'esquema del GET (`PostStaleWriteProblem` i `OutingStaleWriteProblem` a l'OpenAPI). Si `t` és igual, l'escriptura s'aplica. La condició va a l'SQL, i dues escriptures simultànies acaben amb la més nova guanyant (s'ha provat amb `asyncio.gather`, lliçó de TG-80). Les comprovacions de 404, 403 i 429 es fan abans.
- **Cossos separats** a les publicacions: `PostCreateRequest` porta `client_id` i `PostUpdateRequest` porta `client_updated_at`. Cada un rebutja el camp de l'altre (422).
- Els textos ca/es/en de `STALE_WRITE` són al catàleg de la skill `gestio-errors`.
- **Risc acceptat en esborrar una publicació amb foto:** el servei comprova el conflicte, esborra el fitxer i després fa el `DELETE` condicional. Si un `PATCH` de la mateixa autora entra entremig, la resposta és `STALE_WRITE` i la publicació es queda sense foto. L'ordre es manté perquè, al revés, un error en esborrar el fitxer deixaria una imatge pública sense cap fila (review de la PR #238, 08/12/2026).

## Subscripcions a esdeveniments (TG-53)

| Endpoint | Què fa |
|---|---|
| `PUT /api/events/{event_id}/subscription` | Subscriu l'usuari de la sessió, sense cos. 201 si és nova, 200 si ja hi estava; 404 `EVENT_NOT_FOUND`, 409 `EVENT_ALREADY_ENDED`, 422 |
| `DELETE /api/events/{event_id}/subscription` | Dona de baixa, idempotent. 204; 422 si l'identificador no és vàlid |
| `GET /api/me/subscriptions` | Esdeveniments subscrits com a `EventResponse[]`, per `starts_at` i `id` |

Tots demanen sessió (`CurrentSessionDep` + `get_profile`: 401, 403 i 503) i tots els errors són `application/problem+json`. El `PUT` i el `DELETE` són sota `/api/events/`, així que comparteixen el 429 `RATE_LIMITED` del proxy (600 per minut entre tots els clients, [[nginx-proxy-manager]]); `GET /api/me/subscriptions` no. Regles i taula a [[model-de-domini#Subscripció a un esdeveniment (implementat al backend)]].

## Xat d'esdeveniment (TG-64)

Privats, amb sessió (401, 403 i 503 com `GET /api/users/me`). Només subscriptors de l'esdeveniment (`403 FORBIDDEN` si no ho són). Component i flux a [[chat]]; decisions a [[0033-xat-per-esdeveniment-sala-missatge-i-flux]].

| Endpoint | Què fa |
|---|---|
| `POST /api/chat/images` | Puja la foto d'un missatge de xat (TG-949, [[0053-fotos-als-xats|ADR-0053]]): `multipart/form-data` amb `image` (JPEG, PNG o WebP, 5 MB); 201 `{image, image_url}`; `413 IMAGE_TOO_LARGE`, `422 INVALID_IMAGE`, `429 RATE_LIMITED`, `503 MEDIA_UNAVAILABLE`. La referència va al camp `image` del frame `message` o `dm.send` |
| `GET /api/chat/rooms` | Sales dels esdeveniments subscrits i, des de TG-668, de les sortides on es participa, amb el darrer missatge. `ChatRoomResponse` porta `kind` (`event` o `outing`) i `outing_id`, i `event_id` pot ser `null` (canvi de contracte) |
| `PUT /api/outings/{outing_id}/chat/room` | Obre (o crea) la sala d'una sortida; idempotent, 200. `403 FORBIDDEN` si no s'hi participa; `404 OUTING_NOT_FOUND` |
| `GET /api/outings/{outing_id}/chat/messages` | Historial paginat d'una sortida (`before`, `limit` 1 a 50); cal participar-hi. Mateixos 422 que el d'esdeveniment |
| `PUT /api/events/{event_id}/chat/room` | Obre (o crea) la sala; idempotent, 200. 404 `EVENT_NOT_FOUND` |
| `GET /api/events/{event_id}/chat/messages` | Historial paginat per cursor opac (`before`, `limit` 1 a 50); dels altres, només els missatges aprovats, i de qui llegeix, tots els seus (TG-81). 422 `CHAT_INVALID_LIMIT` o `CHAT_INVALID_CURSOR` |
| `WS /api/ws`, sala `chat:event:<event_id>` o `chat:outing:<outing_id>` | Subscripció i enviament de missatges (`client_message_id` obligatori); errors `CHAT_MESSAGE_EMPTY`, `CHAT_MESSAGE_TOO_LONG`, `CHAT_IDEMPOTENCY_CONFLICT`, `RATE_LIMITED`, `PUBSUB_UNAVAILABLE` (només en reintentar un missatge aprovat: un missatge nou el difon el worker en aprovar-lo, TG-81) |

Variables opcionals: `CHAT_RATE_LIMIT_MESSAGES`, `CHAT_RATE_LIMIT_WINDOW_SECONDS` i `CHAT_MESSAGE_MAX_LENGTH` (vegeu [[chat]]).

## Seguiment d'usuaris (TG-62)

Privats, amb sessió (401, 403 i 503 com `GET /api/users/me`); el seguidor és sempre el de la sessió. Decisions a [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]] i model a [[model-de-domini#Seguiments (implementat)]].

| Endpoint | Descripció |
|---|---|
| `POST /api/users/{user_id}/follow` | Segueix l'usuari. 204 si la petició és vàlida, també si ja se seguia. 404 `USER_NOT_FOUND`, 422 `CANNOT_FOLLOW_SELF`, `USER_NOT_FOLLOWABLE` (compte suspès o bandejat) o `FOLLOW_BLOCKED` (bloqueig en qualsevol sentit) |
| `DELETE /api/users/{user_id}/follow` | Deixa de seguir. 204 si la petició és vàlida, també si ja no se seguia; sempre permès |
| `GET /api/users/{user_id}/followers` | Seguidors, per cursor (`limit` 1..100, per defecte 20; `cursor` de com a màxim 256 caràcters). 404 `USER_NOT_FOUND`, 422 `VALIDATION_ERROR` (`limit` o `cursor` fora de rang) o `INVALID_FOLLOW_CURSOR` |
| `GET /api/users/{user_id}/following` | Seguits, per cursor, igual que l'anterior |
| `GET /api/users/me/following/ids` | Ids dels usuaris que segueixo, el seguiment més nou primer, per a l'estat del botó i la cache offline. Com a màxim 5000 ids (`FOLLOWING_IDS_LIMIT`) |

`GET /api/users/{user_id}` torna a més `followers_count`, `following_count` i `is_following`. Els errors propis del seguiment són cinc (`USER_NOT_FOUND`, `CANNOT_FOLLOW_SELF`, `USER_NOT_FOLLOWABLE`, `FOLLOW_BLOCKED` i `INVALID_FOLLOW_CURSOR`) i cap és reintentable. `/me/following/ids` es declara abans de `/{user_id}` només per llegibilitat: `me` no és un UUID i no hi ha conflicte de rutes.

**Límit de peticions:** `POST` i `DELETE /api/users/{id}/follow` passen pel límit per IP del proxy (zona `follow_per_ip`, 10 peticions per segon i ràfega de 100). En passar-se'n, 429 `RATE_LIMITED` en `application/problem+json` i amb `Retry-After`. No s'apliquen a les lectures. Configuració a [[nginx-proxy-manager]] i `infra/nginx-proxy-manager/rate-limit.conf`.

## Xat directe (TG-65)

Els endpoints del xat directe (TG-65) són privats i requereixen sessió. Errors RFC 9457 amb `code`.

| Endpoint | Funció |
|---|---|
| `POST /api/direct-conversations` | Cos `{user_id}`; crea (201) o recupera (200) la conversa de la parella |
| `GET /api/direct-conversations` | Converses amb perfil de l'altre usuari, vista prèvia i no llegits (dels altres, només l'aprovat; TG-81) |
| `GET /api/direct-conversations/{id}/messages` | Historial amb `before` i `limit` (50 per defecte); de l'altre, només els aprovats (TG-81) |
| `POST /api/direct-conversations/{id}/read` | Cos `{last_message_id}`; avança la marca del participant fins al missatge carregat (204); un missatge aliè o inexistent retorna 404 |
| `PUT` / `DELETE /api/users/{id}/block` | Bloqueig i desbloqueig idempotents (204) |

A `/api/ws`, `dm.send` porta `conversation_id`, `text` i `client_message_id`; l'ack correlacionat retorna `id`, `sent_at` i `moderation_status` (TG-81) i confirma acceptació durable, no entrega. `dm.message` comunica el missatge; `dm.typing` és efímer i no es desa. Les connexions autenticades escolten un canal intern per usuari, no una sala subscrita arbitràriament pel client. Flux i límits a [[chat]] i [[0034-outbox-xat-directe]].

## Estat de moderació a l'API (TG-81, tasca 6/8)

L'autora pot saber si el seu contingut s'està avaluant o està en revisió. Decisions de la persona responsable al pla de la tasca #712; model a [[model-de-domini#Estats de moderació del contingut (TG-81)]] i worker a [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]].

**REST.** `moderation_status` (`pending`, `in_review` o `approved`) és obligatori a:

- `ChatMessageResponse` i `DirectMessageResponse` porten `image_url` (TG-949; `null` sense foto o si el missatge és ocult). `ChatMessageResponse`: historials del xat d'esdeveniment i de sortida i darrer missatge de `GET /api/chat/rooms`.
- `DirectMessageResponse`: historial del directe.
- `PostResponse`: `POST`, llistat i `PATCH` de publicacions.

Els altres només reben contingut aprovat (filtre de la 5/8), així que per a ells sempre és `approved`. A `GET /api/direct-conversations`, `last_message_moderation_status` és `null` si la conversa no té missatges.

**Edició d'una publicació aprovada.** `PostResponse.pending_revision` és obligatori i nul·lable: `{text, status}` (`status`: `pending` o `in_review`) només si qui llegeix és l'autora i hi ha una edició pendent; per als altres, sempre `null`. El `text` de la publicació és l'aprovat fins al veredicte.

**WebSocket** (`/api/ws`, [[0030-protocol-websocket-i-revocacio-per-pub-sub]]):

- Els acks de `message` i `dm.send` porten `moderation_status`: `pending` en un enviament nou i l'estat real en un reintent idempotent.
- Les trames `message` i `dm.message` porten `moderation_status`, que sempre és `approved` (només es difon l'aprovat).
- **Trama nova `moderation.status`**, només del servidor cap al client, pel canal privat `direct-user:<user_id>` de l'autora ([[chat#Xat directe (TG-65, en curs)]]). No porta `id` ni `room`:

```json
{"from": null, "frame": {"type": "moderation.status", "payload": {"content_type": "chat_message", "content_id": "<uuid>", "moderation_status": "approved"}}}
```

`content_type` és `chat_message`, `direct_message` o `post` (els valors de `ContentKind`). Si un client envia aquesta trama, rep `VALIDATION_ERROR`, com amb `dm.message`. És *best effort* i no es desa: si l'autora no està connectada, veu l'estat en recarregar, perquè el REST ja el porta.

**Contracte.** `frontend/openapi/openapi.json` i `frontend/src/shared/api/schema.d.ts` regenerats (`test_openapi_copy`). Els acks i les trames del WebSocket no són a l'OpenAPI.

> [!success] Client fet (TG-81, tasca 7/8)
> El frontend fa servir `moderation_status` de l'ack, actualitza l'estat quan arriba la difusió aprovada d'un missatge amb el mateix `id`, consumeix `moderation.status` pel canal privat i mostra a l'autora «s'està avaluant» o «en revisió» a les bombolles i a les publicacions (amb el text de `pending_revision`). Detall a [[frontend#Estat de moderació al client (TG-81, tasca 7/8)]].
>
> A la 6/8 el frontend només es va tocar perquè compilés amb el camp obligatori (desviació aprovada per la persona). La previsualització de `last_message_moderation_status` a la llista de converses no es fa servir al client.

> [!warning] Limitació coneguda
> La imatge d'una publicació pendent continua accessible per `/media/` si se'n coneix la URL. Està fora de l'abast de TG-81.

- **Missatges del minijoc (TG-97):** cada missatge té `kind` (`text`, `minigame_challenge` o `minigame_result`) i, si és del minijoc, `minigame_challenge_id`; l'historial els retorna i el frame `dm.message` els porta només als del minijoc (els de text no canvien). Els publica el servidor (`DirectChatService.post_minigame_message`): sense límit d'enviament ni moderació, idempotents per repte i tipus, i amb lliurament i push per l'outbox com qualsevol missatge. Si un dels dos ha bloquejat l'altre, no es publica res.

## Dispositius i notificacions push (TG-73)

Registre dels dispositius Android perquè rebin notificacions push (FCM). Decisió a [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]; model a [[model-de-domini#Dispositiu registrat per a push (implementat)]]; proveïdor a [[serveis-externs#FCM]]. Són les rutes definitives, que substitueixen les «provisionals» de la US. Errors RFC 9457: 401 `INVALID_SESSION`, 422 `VALIDATION_ERROR`.

| Endpoint | Funció |
|---|---|
| `POST /api/devices` | Cos `{token, platform}`; registra (o renova) el token FCM de l'usuari de la sessió. Respon 200 `{id, platform}`. Idempotent; si el token era d'un altre usuari, passa a aquest |
| `POST /api/devices/unregister` | Cos `{token}`; esborra el token de l'usuari de la sessió. 204 sempre (idempotent: un token desconegut o d'un altre usuari també) |
| `POST /api/auth/logout` | Cos **opcional** `{device_token}`: a més de tancar la sessió, dona de baixa aquest dispositiu. 204 sempre: un `device_token` que no és text s'ignora, i si la baixa falla no es dona de baixa (va per `google_sub` i no depèn de l'estat del compte: un compte suspès o esborrat també es dona de baixa) però el logout respon 204 igualment |
| `POST /api/admin/devices/push-test` | Cos `{user_id, title, body}`; envia un push de prova a tots els dispositius d'un usuari. Només rol `admin` (`require_role`). 200 `{sent}` (0 si no té dispositius o no existeix); 403 `INSUFFICIENT_ROLE`; 503 `PUSH_UNAVAILABLE` si FCM no respon |

- **Xat directe:** quan el destinatari no té cap WebSocket obert, l'outbox crida `FcmPushNotifier` ([[chat]]).
- **Sense credencials FCM** l'API arrenca i els enviaments no arriben (`DisabledPushSender`); la `firebase_admin.App` es tanca a l'aturada del `lifespan`.
- **Limitacions:** sense límit de dispositius per usuari ni *rate limit* (fora d'abast).
- `PUSH_UNAVAILABLE` (503, `ExternalServiceError`) és el codi d'error d'aquest mòdul; vegeu [[0018-errors-rfc-9457-amb-codis-estables]].

## Denúncies de contingut (TG-80)

Qualsevol sessió pot denunciar; la cua només la veuen `admin` i `moderator` (`require_role`, el rol es comprova abans de cercar res). Model a [[model-de-domini#Denúncia de contingut (implementat)]]. Errors RFC 9457: 401 `INVALID_SESSION`, 403 `INSUFFICIENT_ROLE`, `ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED`.

| Endpoint | Funció |
|---|---|
| `POST /api/reports` | Cos `{content_type, content_id, reason, details?}` (`content_type`: `chat_message`, `direct_message`, `outing` o `post`; `reason`: `spam`, `harassment`, `offensive` o `other`; `details` fins a 500 caràcters). 201 amb la denúncia (`pending`). 404 `REPORTED_CONTENT_NOT_FOUND` (inexistent, missatge directe d'una conversa aliena o missatge de xat d'una sala sense subscripció a l'esdeveniment ni participació a la sortida, o contingut ja ocultat per moderació, TG-740, o encara no aprovat, TG-81), 409 `ALREADY_REPORTED`, 422 `CANNOT_REPORT_OWN_CONTENT`, `REPORT_DETAILS_TOO_LONG` o `VALIDATION_ERROR` (també `content_type=event`), 429 `RATE_LIMITED` amb `Retry-After` (TG-786) |
| `GET /api/admin/reports` | Paràmetres `status` (per defecte `pending`), `content_type`, `cursor` i `limit` (1 a 50). Cua de la més antiga a la més nova, amb l'extracte del contingut i, si és una publicació amb imatge, `content_image_url` (`/media/posts/...`, `null` als altres; TG-741). 200 `{items, next_cursor}`; 422 `INVALID_CURSOR` o `VALIDATION_ERROR` |
| `PATCH /api/admin/reports/{report_id}` | Cos `{status}` (`reviewed` o `dismissed`; `pending` és 422 `VALIDATION_ERROR`). 200 amb la denúncia; 404 `REPORT_NOT_FOUND`, 409 `REPORT_ALREADY_RESOLVED`. `reviewed` oculta el contingut denunciat (TG-740) |

- **Resolució concurrent:** de dues resolucions simultànies, la segona rep 409.
- **Límit de denúncies per usuària (TG-786):** 5 cada 60 s per defecte (`REPORTS_WRITE_RATE_LIMIT` i `REPORTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`), amb el port `ReportRateLimiter` i el `RedisSendRateLimiter` amb prefix `reports` ([[redis]]), com el límit d'escriptura dels posts (TG-645). Es comprova abans de cercar el contingut, perquè qui és al límit no pugui sondejar si un contingut existeix. En passar-se'n, 429 `RATE_LIMITED` amb `Retry-After` igual a la finestra (60 s), que és el màxim que cal esperar (decisió de Raquel, 03/12/2026). Si Redis cau, es deixa denunciar ([[0005-redis-nomes-com-a-cache-lazy|ADR-0005]]). A TG-80 (01/12/2026) es va decidir no posar-lo a la US i deixar-lo per a aquest seguiment.
- **Contingut ocultat per moderació (TG-740):** marcar una denúncia com a `reviewed` posa `hidden_at` al contingut en la mateixa transacció que la resol (descartar-la no l'oculta; una segona denúncia revisada no canvia el moment). Ningú, tampoc l'autora, no veu una sortida ni una publicació ocultada: no surt als llistats i el detall, editar-la, esborrar-la o unir-s'hi responen 404, com si no existís. Un missatge ocultat es manté al fil amb `hidden: true` i `text: ""` (l'app hi escriu «Missatge ocultat per moderació» en l'idioma de la persona): a l'historial del xat i dels directes, a l'últim missatge de les sales (`last_message`) i a la llista de converses (`last_message_hidden: true` i `last_message_preview: ""`). El text no surt mai del servidor. No s'envia en temps real: es veu en tornar a carregar, i els frames del WebSocket no porten `hidden` (un missatge en directe mai no està ocultat): un reintent amb el mateix `client_message_id` d'un missatge ocultat el retorna sense difondre'l, i l'outbox dels directes tanca sense lliurar ni notificar un missatge ocultat mentre esperava. La sala de xat d'una sortida ocultada tampoc no existeix: obrir-la, llegir-la o escriure-hi respon 404 `OUTING_NOT_FOUND` i no surt a `GET /api/chat/rooms`. Un contingut ocultat no es pot tornar a denunciar (404). Decisions de Manel (03/12/2026 i, arran de la review de la PR #234, 04/12/2026).
- **`Retry-After` als 429 de l'API:** `RateLimitedError` porta un `retry_after` opcional, i el handler d'errors el posa a la capçalera. Ara només l'envien les denúncies; el límit dels posts i el del xat no en porten.
- Catàleg de codis a la skill `gestio-errors` (`references/cataleg-codis.md`); vegeu [[0018-errors-rfc-9457-amb-codis-estables]].

## Revisió humana de moderació (TG-812)

Cua del contingut marcat per la moderació automàtica ([[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049]]). Només rols `admin` i `moderator` (`require_role`): 401 `INVALID_SESSION`, 403 `INSUFFICIENT_ROLE`.

| Endpoint | Funció |
|---|---|
| `GET /api/admin/moderation-reviews` | Paràmetres `content_type` (`ReviewableKind`: `chat_message`, `direct_message`, `post`; `story` retorna 422 `VALIDATION_ERROR`), `cursor` i `limit` (1 a 50). Cua ordenada per `(flagged_at, id)` ascendent, filtrada per versió actual i estat `in_review`, amb `image_url` (`/media/posts/...` en publicacions noves amb imatge, `null` en edicions i xats). 200 `{items, next_cursor}`; 422 `INVALID_CURSOR` o `VALIDATION_ERROR` |
| `PATCH /api/admin/moderation-reviews/{review_id}` | Cos `{decision}` (`approve` o `reject`). Bloqueig `FOR UPDATE` de la revisió i del contingut: 200 `ResolvedReviewResponse` (`{id, content_type, content_id, version, moderation_status}`) en resoldre (en aprovar, difon al xat o reobre l'outbox del xat directe respectant bloquejos i `hidden_at`, i avisa l'autora); 404 `MODERATION_REVIEW_NOT_FOUND`, 409 `MODERATION_REVIEW_CONFLICT` (ja resolta, esborrada o editada) |

## Supervisió del panell (TG-79)

Lectura per al panell d'administració ([[frontend#Supervisió i mètriques (TG-79)]]). Només rols `admin` i `moderator` (`require_role`): la resta rep 403 `INSUFFICIENT_ROLE`. Codi a `app/*/supervision`; el domini i l'aplicació no importen cap altra feature (contracte d'import-linter), i el repositori (infraestructura) llegeix les taules d'usuaris, ràtxes, esdeveniments, subscripcions, publicacions, sortides i xats.

| Endpoint | Funció |
|---|---|
| `GET /api/admin/metrics` | Xifres agregades: usuaris (comptes `active` no esborrats), actius avui i en els últims 7 dies (inici de sessió o ratxa), registres nous, subscripcions, publicacions, sortides i missatges de xat (sales i directe) dels últims 7 i 30 dies. Els períodes són dies sencers en UTC, avui inclòs (`UsageWindows`). L'activitat compta totes les files, sigui quin sigui l'estat del compte de l'autor. Cache a Redis de 5 minuts (`supervision:metrics`) i un sol càlcul alhora per worker. Cap dada personal |
| `GET /api/admin/events` | Esdeveniments amb el nombre de subscripcions, publicacions i sortides, de l'inici més tardà al més primerenc i paginats per cursor (`limit` 1-100, 20 per defecte). Filtres: `category` i `starts_from`/`starts_to` (dies UTC, tots dos inclosos). 422 `SUPERVISION_INVALID_CURSOR` o `SUPERVISION_INVALID_RANGE` |

- **Sense índexs nous (decisió de TG-79):** les mètriques filtren per `created_at`/`sent_at`/`last_login_at` sense índex, és a dir, recorren les taules. Es calculen com a molt un cop cada 5 minuts per worker (cache i un lock per procés, creat al lifespan i injectat al servei, sense estat global de mòdul: [[0017-injeccio-de-dependencies-i-services-singleton]]) i només per al personal; un índex a cada columna alentiria cada missatge i publicació que s'escriu. Es revisarà si les taules creixen prou perquè la consulta sigui lenta.
- **Redis caigut:** la cache falla en silenci i cada petició torna a calcular les xifres, una darrere l'altra dins del worker.
- **Sense límit de peticions:** només hi entra el personal i les mètriques van per cache.

## Minijoc amb reptes (TG-97)

Reptes entre dos usuaris amb una conversa directa ([[model-de-domini#Minijoc amb reptes (implementat al backend)]]). Codi a `app/*/minigame`; el domini i l'aplicació no importen cap altra feature (contracte d'import-linter): qui es pot reptar ho diu el port `ChallengeAudience` (l'adaptador llegeix les taules del xat directe) i l'activitat va a les fites per `ActivityLog`.

| Endpoint | Funció |
|---|---|
| `POST /api/minigame/challenges` | Cos `{opponent_id}`. Crea el repte amb una ronda de 10 preguntes. 201; 422 `MINIGAME_CANNOT_CHALLENGE_SELF` o `MINIGAME_NO_CONVERSATION` (sense conversa o amb un bloqueig); 429 `RATE_LIMITED` després de 5 reptes en 10 minuts (fail-open si Redis no respon) |
| `GET /api/minigame/challenges/{id}` | Estat per a la sessió (`to_play`, `waiting`, `complete`, `expired`), la seva puntuació i, si hi han jugat tots dos, el resultat. Torna a publicar els missatges que faltin i posa al dia les fites de la sessió (vegeu més avall). 404 `MINIGAME_CHALLENGE_NOT_FOUND` també si la sessió no hi juga |
| `POST /api/minigame/challenges/{id}/round` | Cos opcional `{untimed}`, `lang` opcional. Dona la ronda sense les respostes i fixa l'inici; tornar-la a demanar retorna la mateixa amb el mateix inici. `seconds_left` diu els segons que queden pel rellotge del servidor (`null` sense límit). 409 `MINIGAME_ALREADY_PLAYED` o `MINIGAME_CHALLENGE_EXPIRED` |
| `POST /api/minigame/challenges/{id}/answers` | Cos `{answers}` (una opció 0-3 o `null` per pregunta). Puntuació, respostes correctes, rècord i, si escau, resultat. 409 `MINIGAME_NOT_STARTED` o `MINIGAME_ALREADY_PLAYED`; 422 `MINIGAME_ANSWERS_INVALID` |
| `GET /api/minigame/record` | `{best_score}` de la sessió (`null` sense partides) |

- **Temps:** el servidor guarda l'inici de cada partida; amb límit, les respostes que arriben més tard d'1 minut i 5 segons de marge compten 0 (`timed_out`). Sense límit (WCAG 2.2.1) no hi ha tope.
- **Caducitat:** un repte que no han acabat tots dos caduca 48 hores després de crear-se; una partida començada abans encara es pot acabar.
- **Banc de preguntes:** `app/infrastructure/minigame/questions.json` (45 preguntes, 15 per tema, en ca/es/en), versionat al repo i carregat un cop al lifespan (`app.state.minigame_bank`). No és a la base de dades perquè només es llegeix; els reptes en guarden els ids, de manera que una pregunta no es treu ni canvia d'id.
- **Concurrència:** una partida per jugador i repte (clau primària); de dues peticions alhora, la primera fixa l'inici i només una desa les respostes.
- **Fites:** `minigame_challenge_sent`, `minigame_played`, `minigame_record_beaten` i `minigame_won` (al guanyador, quan acaba el segon jugador), amb el total de l'usuari.
- **Missatges al xat directe (PR 2):** en crear el repte, el qui repta n'envia el missatge (`minigame_challenge`); quan acaba el segon jugador, aquest envia el resultat (`minigame_result`), amb les dues puntuacions i qui ha jugat sense límit de temps. El text va en l'idioma de qui el rep, perquè la notificació push s'entengui; l'app el mostra com una targeta. El resultat del repte (`result`) diu també `challenger_untimed` i `opponent_untimed`.
- **Després de desar (reviews de la PR #279):** un cop desat el repte o la partida, res no fa fallar la petició. Els errors de la base de dades del minijoc, de les fites i de la lectura d'usuaris es mapegen a `ExternalServiceError` (ADR-0018), queden al log i es reprenen: els missatges es tornen a publicar i les fites es tornen a enviar (amb els totals) quan la sessió llegeix el repte. Aquest `GET` té doncs efectes d'escriptura idempotents.
- **Rècord:** `finish_play` el decideix amb un bloqueig consultiu per jugador, dins la transacció que desa la partida.
- **Llista de converses:** `last_message_kind` (`text`, `minigame_challenge`, `minigame_result` o `null`) perquè l'app tradueixi la previsualització dels missatges del minijoc.
- **Fora d'aquest PR:** l'app (PR 3 de TG-97).

## Preferències de notificació (TG-74, TG-864)

`GET` i `PUT /api/users/me/notification-preferences`, amb sessió (401, 403, 422 RFC 9457). Cos i resposta: `categories`, `lead_times`, `new_followers`, `photo_votes`, `daily_image` i `direct_messages`. Al `PUT`, un interruptor que no s'envia conserva el valor desat. `location` és obsolet: s'accepta, no es desa i la resposta sempre el torna `null` ([[0050-interruptors-per-tipus-d-avis-sense-proximitat]]).

Amb `direct_messages` apagat, el destinatari no rep el push d'un missatge privat (TG-879).

Els avisos push de seguidor nou, vot a una foto i imatge del dia no tenen endpoints propis: els dos primers surten després de respondre a `POST /api/users/{user_id}/follow` i a `PUT /api/events/{event_id}/photo-vote`, i el tercer des del planificador ([[0051-avisos-socials-i-de-la-imatge-del-dia]]). La resposta d'aquests endpoints no canvia.

## Recordatoris d'esdeveniments (TG-75)

Tasca periòdica i endpoint de prova per als avisos push d'abans d'un esdeveniment. Decisió, destinataris i limitacions a [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]; model i registre de lliuraments a [[model-de-domini#Recordatoris d'esdeveniments i registre de lliuraments (implementat)]]; planificador a [[backend-hexagonal#Planificador]].

- **Tasca `event-notifications`:** registrada a `register_jobs` (`app/infrastructure/scheduler/jobs.py`); cada `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` (300 per defecte, > 0) crida `EventNotificationService.run()`, que no llança mai i resumeix l'execució (`events_reviewed`, `sent`, `skipped`, `errors`) en un log. Obté els esdeveniments dels propers 7 dies amb `EventService.upcoming(7)` (mateix cache de Redis i TTL que l'API, [[0031-fonts-d-esdeveniments-sota-demanda]]).
- **Servei al `lifespan`:** `EventNotificationService` es construeix a `app/main.py` amb les mateixes classes que els proveïdors HTTP i es desa a `app.state.event_notification_service`, també amb `SCHEDULER_ENABLED=false`.

| Endpoint | Funció |
|---|---|
| `POST /api/admin/events/{event_id}/push-test` | Només rol `admin` (`require_role`). Envia el recordatori de l'esdeveniment als dispositius de l'administrador que crida, i només a ell, en el seu idioma preferit i amb l'antelació que tocaria ara (o 1 dia). No registra res al registre de lliuraments. 200 `{sent}` (0 si l'administrador no té dispositius); 401 `INVALID_SESSION`; 403 `INSUFFICIENT_ROLE`, `ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED`; 404 `EVENT_NOT_FOUND`; 422 `VALIDATION_ERROR`; 503 `PUSH_UNAVAILABLE`, `SESSION_UNAVAILABLE` o `DATABASE_UNAVAILABLE` |

Router a `app/infrastructure/events/admin_router.py`, amb `operation_id` `push_test_event`; el contracte és a `frontend/openapi/openapi.json`.

## Exportació d'un esdeveniment al calendari (TG-76)

| Endpoint | Funció |
|---|---|
| `GET /api/events/{event_id}/calendar.ics` | Públic. Retorna l'esdeveniment com a iCalendar (`text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="perseida-<event_id>.ics"`). 200; 404 `EVENT_NOT_FOUND`; 422 `VALIDATION_ERROR` (`event_id` no és UUID); 429 `RATE_LIMITED` (del proxy); 500 |

Router a `app/infrastructure/events/router.py` (`operation_id` `get_event_calendar`); servei `EventCalendarService`, port `EventCalendarRenderer` i adaptador `IcalEventCalendarRenderer` amb `icalendar` 7.3.2 (únic lloc que l'importa). Llegeix amb `EventRepository.get` i no refresca les fonts. Format i regles a [[contracte-esdeveniments#Exportació al calendari (TG-76)]]; app a [[frontend#Afegeix al calendari (TG-76)]].

## US de Taiga relacionades

- TG-36 (Imatge Docker del backend i publicació a GHCR)
- TG-37 (Docker Compose amb cinc serveis)
- TG-39 (esquelet FastAPI hexagonal)
- TG-40 (PostgreSQL async amb SQLModel)
- TG-41 (Alembic)
- TG-44 (JWKS)
- TG-45 (model d'usuari, alta automàtica i tancament de sessió)
- TG-46 (cache APOD)
- TG-60 (quiz diari)
- TG-628 (publicacions de text en un esdeveniment)
- TG-53 (subscripció i baixa d'un esdeveniment)
- TG-88 (APScheduler; infraestructura implementada, vegeu [[backend-hexagonal]])
- TG-63 (endpoint WebSocket `/api/ws`)
- TG-64 (xat d'esdeveniment: REST i sales del WebSocket)
- TG-304 (Jerarquia d'errors i handler RFC 9457)
- TG-629 (sortides d'observació creades pels usuaris)
- TG-73 (integració amb FCM i registre de tokens de dispositiu)
- TG-78 (gestió d'usuaris i suspensió de comptes)
- TG-75 (recordatoris d'esdeveniments amb el planificador; absorbeix TG-94)
- TG-55 (fitxa tècnica i explicació d'un esdeveniment)
- TG-76 (exportació d'un esdeveniment al calendari en format iCalendar)
- TG-81 (moderació asíncrona: estat de moderació a l'API i trama `moderation.status`)

## Estat d'implementació

- **Codi base FastAPI (TG-39)**: implementat (capes domain, application, infrastructure i mòdul health).
- **Gestió d'errors i correlació (TG-304)**: implementat (RFC 9457, X-Correlation-ID).
- **Persistència PostgreSQL (TG-40)**: implementat.
- **Planificador APScheduler (TG-88)**: infraestructura implementada (vegeu [[backend-hexagonal]]).
- **Contenidorització i pipeline GHCR (TG-36)**: implementat (Dockerfile multi-stage, workflow GitHub Actions, proves locals a `infra/scripts/test-backend-docker.sh`).
- **Validació de tokens de Google i sessió pròpia (TG-44)**: implementat (JWKS, JWT HS256, sessions a Redis, `/api/auth/google`, `/api/auth/refresh`, `CurrentSessionDep`).
- **Usuari, alta automàtica i tancament de sessió (TG-45)**: implementat (`UserService`, `SqlUserRepository` amb alta concurrent segura, `/api/auth/logout`, `/api/users/me`, error `EMAIL_ALREADY_REGISTERED`).
- **WebSocket `/api/ws` (TG-63)**: implementat (`RealtimeSession` a `application/realtime`, router a `infrastructure/realtime`, embolcall `{type, room?, payload, id}`, autenticació pel primer frame, heartbeat i revocació per pub/sub; vegeu [[0030-protocol-websocket-i-revocacio-per-pub-sub]]). Requereix la llibreria `websockets` perquè uvicorn accepti el handshake. Les sales de xat d'esdeveniment són de TG-64 (vegeu [[chat]]); les del xat directe, de TG-65.
- **Quiz diari (TG-60)**: implementat (`QuizService`, banc de 100 preguntes, cache a Redis, `/api/quiz/today` i `/api/quiz/today/answer`).
- **Sortides d'observació (TG-629)**: backend implementat (`OutingService`, taula `outings`, `/api/outings`); l'app, pendent (tasques #640 i #641).
- **Publicacions d'esdeveniment (TG-628)**: implementat (`PostService`, `SqlPostRepository`, taula `posts` i els quatre endpoints).
- **Subscripcions a esdeveniments (TG-53)**: backend implementat (`SubscriptionService`, `SqlEventSubscriptionRepository`, taula `event_subscriptions` i els tres endpoints); l'app, implementada: estrella a cada fila del llistat i a la fitxa de l'esdeveniment (mapa i Agenda) i pestanya «Els meus» (vegeu [[frontend#Subscripcions a esdeveniments (TG-53)]]).
- **Asteroides propers (TG-54)**: backend implementat (`AsteroidService`, `JplClient`, `/api/asteroids/*`); l'app, fora d'abast.
- **Zones d'observació recomanades (TG-71)**: backend implementat (`ZoneRecommendationService`, `/api/observation-zones/recommended`); l'app és TG-72 (Raquel).
- **Punts de trobada amb Spotwise (TG-352)**: backend implementat (`MeetingPointService`, port `SpaceSearch`, `SpotwiseSpaceClient` i mock `ExampleSpaceSearch`, `/api/meeting-points`); l'app, pendent (PR 2 i 3 de l'stack).
- **Dispositius i push (TG-73)**: implementat (`DeviceService`, `PushService`, `FirebasePushSender`, `FcmPushNotifier`, taula `device_registrations`, `/api/devices`, `/api/devices/unregister`, baixa opcional al logout i `/api/admin/devices/push-test`); l'app Android, implementada (vegeu [[frontend#Notificacions push i registre del dispositiu (TG-73)]]).
- **Supervisió del panell (TG-79)**: implementat (`SupervisionService`, `SqlSupervisionRepository`, `/api/admin/metrics` i `/api/admin/events`); el panell, implementat (secció «Supervisió»).
- **Migracions Alembic (TG-41)**: pendent.
- **Xat d'esdeveniment (TG-64)**: backend implementat (`ChatService`, taules `chat_rooms` (abans `event_chat_rooms`) i `chat_messages`, tres endpoints REST i les sales `chat:event:<id>` del WebSocket; vegeu [[chat]]). El moderador és provisional (aprova tot) fins a #81.
- **Recordatoris d'esdeveniments (TG-75)**: implementat (`EventNotificationService`, tasca `event-notifications`, taula `event_notification_deliveries`, `/api/admin/events/{event_id}/push-test`); l'app mostra l'avís i obre l'esdeveniment (vegeu [[frontend#Recordatoris d'esdeveniments (TG-75)]]).
- **Exportació al calendari (TG-76)**: implementat (`EventCalendarService`, `IcalEventCalendarRenderer`, `/api/events/{event_id}/calendar.ics`); l'app, implementada (botó «Afegeix al calendari» a la fitxa).
- **Resta de serveis (moderació real i purga)**: planificat.

## Enllaços

- [[arquitectura-fisica]], [[visio-general]], [[backend-hexagonal]]
- [[postgres]], [[redis]], [[nginx-proxy-manager]], [[moderation]], [[chat]]
