---
titol: "Backend: arquitectura hexagonal"
tipus: arquitectura
estat: vigent
data: "2026-12-08"
us: ["TG-85", "TG-39", "TG-40", "TG-41", "TG-45", "TG-46", "TG-88", "TG-205", "TG-304", "TG-629", "TG-75", "TG-101", "TG-361", "TG-68"]
font: "backend/README.md, memòria §3.4.1; Taiga: backlog (llistat de US, 2026-10-07); PR #257 (TG-361); TG-68, tasques #836 a #841 i decisions de la persona responsable (07/12/2026), branca feature/TG-68-Publicacions-de-24-hores-backend"
etiquetes: [arquitectura, backend, hexagonal]
---

# Backend: arquitectura hexagonal

Un **únic procés FastAPI** (async) integra tres responsabilitats ([[0003-un-sol-proces-fastapi]]): API REST per a l'app i el panell d'admin, WebSocket per al xat en temps real (amb pub/sub de Redis) i planificador APScheduler in-process (notificacions programades, reinici de ràtxes diàries i purga de contingut caducat).

> [!note] Estat d'implementació
> El backend ja disposa d'una aplicació FastAPI asíncrona amb les capes de domini, aplicació i infraestructura, un mòdul de salut i una infraestructura inicial de persistència PostgreSQL asíncrona. TG-40 està en revisió a la PR #15. La integració amb una instància real de PostgreSQL, PostGIS i les migracions Alembic s'han de validar en els passos corresponents.

## Capes

```mermaid
flowchart LR
    subgraph Infrastructure
        API[Controllers<br/>REST / WebSocket]
        DB[(Repositories<br/>PostgreSQL + PostGIS)]
        RC[(Redis)]
        EXT[NASA / weather<br/>clients]
        MOD[Moderation client]
        FCM[FCM client]
    end
    subgraph Application
        SVC[Services<br/>use cases]
    end
    subgraph Domain
        DOM[Entities and rules<br/>streaks, achievements,<br/>zone scoring, moderation]
        PORTS{{Ports}}
    end
    API --> SVC --> DOM
    SVC --> PORTS
    DB -.implements.-> PORTS
    RC -.implements.-> PORTS
    EXT -.implements.-> PORTS
    MOD -.implements.-> PORTS
    FCM -.implements.-> PORTS
```

- `domain`: entitats riques (validen invariants i multiplicitats), value objects, errors de domini i **ports**. Sense dependència de frameworks, BD ni serveis externs; l'única llibreria externa permesa és Pydantic ([[0016-ports-i-entitats-riques-al-domini]]). Els tests s'escriuen abans del codi, amb TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada]]; vegeu [[0004-arquitectura-hexagonal-i-tdd-al-domini]]).
- `application`: casos d'ús com a **services singleton** injectats amb `Depends` ([[0017-injeccio-de-dependencies-i-services-singleton]]); orquestren el domini a través dels ports.
- `infrastructure`: tot el que toca l'exterior: endpoints, WebSockets, persistència, Redis, clients externs i *exception handlers* ([[0018-errors-rfc-9457-amb-codis-estables]]). Implementa els ports del domini.

Les dependències només van cap endins (`infrastructure` → `application` → `domain`) i cada capa s'organitza per mòduls (`app/<capa>/<mòdul>/`).

**Mòduls de funcionalitat independents:** dues funcionalitats (p. ex. `auth` i `users`) no s'importen entre elles a `domain` ni a `application`. El que comparteixen viu als mòduls `shared`: `AccountStatus` a `app/domain/shared/account.py`, `Location` (punt WGS 84 que fan servir `events`, `outings` i `observation_zones`) a `app/domain/shared/location.py` i els codis d'error comuns (`INVALID_SESSION`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`) a `app/application/shared/error_codes.py`. A `infrastructure`, `main.py` les compon (p. ex. entrega `UserAccountGateway` a `build_auth_service`), de manera que `auth` no depèn de `users`; la regla la vigila `backend/tests/architecture`. L'aïllament es vigila feature a feature, a mesura que n'apareixen (decisió de l'equip a la revisió de la PR del domini del xat, TG-64): els contractes d'import-linter de `pyproject.toml` cobreixen `quiz`, `chat`, `posts`, `stories`, `outings`, `direct_chat` i `observation_zones` (cap d'ells importa altres features) i els tests d'arquitectura cobreixen `auth` i `users`. Quan una feature necessita una dada d'una altra, en defineix un port propi i la infraestructura el connecta: `posts` i `outings` només necessiten saber si un esdeveniment existeix i ho demanen cadascuna amb el seu port `EventLookup` (`app/domain/posts/ports.py` i `app/domain/outings/ports.py`); per a `posts`, `infrastructure/posts/dependencies.py` hi connecta `SqlEventRepository`, que el compleix per estructura (TG-628), i `stories` fa el mateix amb el seu (TG-68). Les regles d'imatge que comparteixen `posts` i `stories` (mida, costat màxim i codis) són a `app/domain/shared/images.py`. `notifications` importa `events` amb excepcions d'import-linter explícites (TG-75): el domini (`reminders` i els ports, per a `AstronomicalEvent`) i el servei d'enviament de recordatoris (`EventService`, el model, els ports i `EVENT_NOT_FOUND`), que orquestra els esdeveniments sense que cap d'ells l'importi de tornada. Són pragmàtiques; l'alternativa és un `Protocol` `UpcomingEvents` propi al domini de notificacions ([[0040-recordatoris-d-esdeveniments-amb-el-planificador]]). Encara no hi ha un contracte `independence` entre totes les features; el xat, per exemple, no impedeix que `events` o `users` importin `app.domain.chat`.

Errors: la jerarquia viu als mòduls `shared` de cada capa (`DomainError` i subclasses a `app/domain/shared/`; `ApplicationError`, `UnauthorizedError`, `ForbiddenError` i `ExternalServiceError` a `app/application/shared/`). Només `infrastructure` coneix HTTP: `app/infrastructure/api/` té el middleware `X-Correlation-ID` i els *exception handlers* que els tradueixen a RFC 9457 (vegeu [[0018-errors-rfc-9457-amb-codis-estables]]).

## Planificador

El planificador és un **port** del domini (`JobScheduler`, `app/domain/scheduler/ports.py`) i APScheduler (`AsyncIOScheduler`) un **adaptador** d'infraestructura (`app/infrastructure/scheduler/`), d'acord amb [[0003-un-sol-proces-fastapi]] i [[0016-ports-i-entitats-riques-al-domini]]:

- S'inicia i s'atura al *lifespan* de FastAPI; sense *job store* persistent (les tasques es registren a l'arrencada).
- **Punt únic de registre:** `register_jobs(scheduler, event_notifications, stories, *, daily_image, interval_seconds, stories_purge_interval_seconds)` (`app/infrastructure/scheduler/jobs.py`); les US de cada funcionalitat (purga de 24 h, notificacions) hi afegeixen la seva tasca i, si cal, el servei que reben com a paràmetre. Els serveis es construeixen al *lifespan* (`app/main.py`) amb les mateixes classes que els proveïdors HTTP ([[0017-injeccio-de-dependencies-i-services-singleton]]); `register_jobs` només els enllaça.
- **Tasques registrades:** `event-notifications` (TG-75), cada `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` (300 per defecte): `EventNotificationService.run()`, que mai no llança ([[0040-recordatoris-d-esdeveniments-amb-el-planificador]], [[api#Recordatoris d'esdeveniments (TG-75)]]). `stories-purge` (TG-840), cada `STORIES_PURGE_INTERVAL_SECONDS` (900 per defecte): esborra les històries caducades. `daily-image` (TG-864), amb el mateix període que els recordatoris: `DailyImageNotificationService.run()`, que tampoc no llança ([[0051-avisos-socials-i-de-la-imatge-del-dia]]).
- Cada tasca s'executa amb `max_instances=1` i `coalesce=True`; una excepció es registra (log JSON amb el camp `job`) sense aturar el planificador ni l'API.
- `SCHEDULER_ENABLED` (per defecte `true`) i `SCHEDULER_TIMEZONE` (per defecte `UTC`); l'endpoint de salut informa del component `scheduler` només si està activat.
- Un únic procés d'API: amb diverses rèpliques caldria un bloqueig distribuït amb Redis. El registre de lliuraments dels recordatoris evita els duplicats encara que dues execucions se solapin, però no la feina repetida.
- Els logs de l'API (també els d'uvicorn) s'emeten com a JSON, una línia per registre i amb `correlation_id` quan n'hi ha, des de `app/infrastructure/logging.py` (vegeu [[0022-logging-json-global-amb-stdlib]]). Un fus horari desconegut falla a l'arrencada.

## Mode E2E

Per als tests de cap a cap (TG-361) el backend té un **mode E2E** opcional que viu a `app/infrastructure/e2e/`, dins la capa d'infraestructura perquè el vigili el contracte `layers` d'import-linter: `config.py` (`E2ESettings`), `router.py` (endpoint), `dependencies.py` (proveïdor del servei), `role_store.py` (adaptador `SqlTestRoleStore` del port `TestRoleStore` de `app/domain/auth/ports.py`), `transport.py` (`NoExternalHttp`) i `seed.py` (fixtures).

- **Activació:** només amb `E2E_LOGIN_ENABLED=true`. Amb `APP_ENV=production` l'aplicació no arrenca (`E2ESettings` ho rebutja), de manera que mai no es pot activar a producció.
- **Inici de sessió de prova:** `POST /api/auth/test-login`, ocult a l'OpenAPI (`include_in_schema=False`) i registrat només en mode E2E. Rep un rol (`user`, `moderator` o `admin`) i, opcionalment, un correu del domini reservat `example.test`; emet una sessió real (JWT i Redis) amb `TestLoginService`, que es construeix un sol cop al *lifespan* com `AuthService` ([[0017-injeccio-de-dependencies-i-services-singleton]]). Si el correu no correspon al compte vinculat, respon 409 sense crear cap sessió.
- **Sense dependències externes:** el planificador no s'inicia, la llista de fonts d'esdeveniments queda buida, FCM es substitueix per un emissor desactivat i tots els clients HTTP del *lifespan* (Google, NASA, esdeveniments, Spotwise, Open-Meteo, JPL) usen el transport `NoExternalHttp`, que falla abans d'enviar cap petició.
- **Fixtures:** `python -m app.infrastructure.e2e.seed` buida les dades (`TRUNCATE` de `users`, `astronomical_events`, `apod` i `quiz_days`), sembra un esdeveniment, la seva sala de xat, el qüestionari del dia i un APOD deterministes, i buida la base de dades de Redis. És destructiu per disseny i té una doble guarda: la CLI exigeix mode E2E, `APP_ENV=e2e`, la base de dades `perseida_e2e`, Redis a la base de dades 15 i hosts locals (`db`/`cache`, `localhost`, `127.0.0.1`, `::1`) abans de connectar-se; `seed_data` torna a comprovar el mode, l'host i el nom de la base de dades (`perseida_e2e` o `perseida_e2e_<hex>` dels tests) sobre el motor que rep.

## Patró per a dades externes

Per exemple l'APOD: la primera petició crida l'API externa i desa el resultat a Redis (i a PostgreSQL si cal); les següents es serveixen de la cache. Si l'API externa cau, es retornen les dades en cache en lloc d'un 500 ([[0005-redis-nomes-com-a-cache-lazy]]).

## Stack

Python, FastAPI (async), SQLModel (SQLAlchemy) + Alembic (s'executa a l'entrypoint del contenidor), PostgreSQL 18 + PostGIS, Redis 8, APScheduler, `uv`. Autenticació: Google OAuth2 + PKCE, validació de tokens de Google via JWKS i sessió pròpia (JWT) ([[0008-google-oauth2-pkce-jwks-i-sessio-propia]]). Moderació: microservei amb models locals, asíncrona ([[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]).

## Estructura planificada

```
backend/
├── app/
│   ├── domain/<module>/        # rich entities, value objects, errors, ports
│   ├── application/<module>/   # use cases (singleton services)
│   └── infrastructure/<module>/ # API routes, persistence, redis, external clients
├── alembic/               # migrations
├── tests/
│   ├── fixtures/          # recorded NASA/weather responses, geo data
│   ├── factories/         # users, events, messages, achievements
│   └── moderation_dataset/# labeled moderation evaluation set (ca/es/en)
├── pyproject.toml
└── .env.example
```

## Qualitat i proves

`ruff` (complexitat màxima 10), `mypy` strict, SonarQube Cloud. Piràmide de tests 60 % unitàries / 30 % integració / 10 % E2E. Cobertura: 80 % global i 90 % del codi nou (bloquejant a la CI des de TG-359 via `--cov-fail-under=80`, `diff-cover` i SonarQube Cloud); mutation testing al domini (score ≥ 70 %, `mutmut` bloquejant a la CI des de TG-359). Llindars NFR: recursos en cache ≤ 200 ms, consultes de proximitat ≤ 150 ms, endpoints privats rebutgen peticions sense sessió vàlida (401/403). Detalls a [[testing]] i [[qualitat]].

## Enllaços

- [[visio-general]], [[api]], [[postgres]], [[redis]], [[moderation]]
- [[serveis-externs]], [[contracte-spotwise]], [[model-de-domini]]
- [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]
