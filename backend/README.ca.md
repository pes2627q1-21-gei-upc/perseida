# Perseida · Backend

[English](README.md) | **Català** | [Español](README.es.md)

> 🚧 **En construcció.** El projecte és al primer sprint. `app/` i `tests/` ja són reals (el mòdul `health` és l'exemple de referència), però la majoria de mòduls (persistència, autenticació, xat) encara no estan implementats.

Backend de **Perseida**, una aplicació mòbil multiplataforma de divulgació, exploració i seguiment de fenòmens astronòmics, desenvolupada com a projecte de PES (UPC-FIB). Exposa l'API REST i el xat en temps real que fan servir l'app mòbil i el panell d'administració, i integra les NASA Open APIs i altres proveïdors externs.

## Responsabilitats

Un únic procés FastAPI integra tres responsabilitats:

- **API REST** per a l'app mòbil i el panell d'administració (Swagger/OpenAPI sempre sincronitzat amb el codi).
- **WebSocket** per al xat en temps real (sales d'esdeveniment i 1-a-1), amb Redis pub/sub.
- **Planificador (APScheduler, dins del procés)** per a tasques periòdiques: notificacions programades, reinici de ràtxes diàries i purga de contingut caducat (publicacions multimèdia de 24 h).

Àrees funcionals principals: esdeveniments astronòmics (catàleg, filtres, mapa, subscripcions, exportació `.ics`), contingut diari de la NASA (APOD), gamificació (ràtxes, fites, quiz diari), comunitat (seguiment, xats d'esdeveniment, xats directes, votació de fotografies), recomanació de zones d'observació (meteorologia + contaminació lumínica + PostGIS), notificacions (FCM), moderació i administració.

## Stack tecnològic

| Àmbit | Tecnologia |
|---|---|
| Llenguatge | Python 3.14 |
| Framework | FastAPI (async) |
| ORM / migracions | SQLModel (SQLAlchemy) · Alembic (s'executa automàticament a l'entrypoint del contenidor) |
| Base de dades | PostgreSQL 18 + PostGIS (font de veritat) |
| Cache / pub-sub | Redis 8 (cache lazy amb TTL; res es persisteix només aquí) |
| Planificador | APScheduler |
| Autenticació | Google OAuth2 + PKCE · validació de tokens de Google via JWKS · sessió pròpia del backend (JWT) |
| Moderació | Microservei local `moderation`: SingGuard (text, amb regles de spam) i Falconsai (imatges), pensat per a moderació asíncrona ([ADR-0041](../obsidian_vault/decisions/0041-moderacio-local-asincrona-amb-singguard-i-falconsai.md)); encara no el fa servir cap funcionalitat ni és desplegat a producció |
| Dependències | `uv` (versions exactes, `uv.lock` versionat) |
| Qualitat | `ruff` (lint + format, complexitat màx. 10), `mypy` estricte, SonarQube Cloud, `bandit` (seguretat del codi), `pip-audit` (vulnerabilitats de les dependències, OSV) |
| Tests | `pytest`, `pytest-asyncio`, `pytest-cov`, `pytest-randomly`, `pytest-xdist`, `httpx`, `respx` |

## Arquitectura: hexagonal

```mermaid
flowchart TB
    subgraph Infrastructure
        CTRL[Controllers<br/>rutes FastAPI]
        REPO[(Repositoris i clients<br/>PostgreSQL, Redis, NASA,<br/>moderation, FCM)]
    end
    subgraph Application
        SVC["Services<br/>(casos d'ús)"]
    end
    subgraph Domain
        ENT[Entitats i regles<br/>ràtxes, fites,<br/>puntuació de zones, moderació]
        PORTS{{Ports}}
    end
    CTRL --> SVC
    SVC --> ENT
    SVC --> PORTS
    REPO -.implementa.-> PORTS
```

- `domain`: lògica de negoci sense dependència de frameworks, BD ni serveis externs (l'única llibreria externa permesa és Pydantic). Conté les entitats, els value objects, els errors de domini i els **ports** (`Protocol`) que descriuen què necessita el negoci de l'exterior ([ADR-0016](../obsidian_vault/decisions/0016-ports-i-entitats-riques-al-domini.md)).
- `application`: **services** (casos d'ús) que orquestren les entitats a través dels ports. Sense regles de negoci pròpies ni FastAPI, SQLModel, Redis o httpx.
- `infrastructure`: tot el que toca l'exterior: **controllers** (rutes FastAPI), **repositoris** i clients externs que implementen els ports, i el *composition root* (`dependencies.py`, `@lru_cache` + `Depends`, [ADR-0017](../obsidian_vault/decisions/0017-injeccio-de-dependencies-i-services-singleton.md)).

**Regla de dependències:** `domain` només importa la biblioteca estàndard, Pydantic i `app.domain`; `application` només això i `app.application`; `infrastructure` pot importar qualsevol capa. Ho verifica `tests/architecture/test_layer_dependencies.py`.

Patró per a dades externes (p. ex. APOD): la primera petició crida l'API externa i en desa el resultat a Redis (i a PostgreSQL quan cal); les següents se serveixen des de la cache. Si l'API externa cau, es retornen les dades de la cache en lloc d'un 500.

## Estructura

```
backend/
├── app/
│   ├── main.py            # app factory de FastAPI i lifespan
│   ├── domain/            # entities, value objects, ports
│   │   ├── shared/        # jerarquia DomainError
│   │   └── health/        # models i ports
│   ├── application/       # services
│   │   ├── shared/        # jerarquia ApplicationError
│   │   └── health/        # cas d'ús
│   └── infrastructure/    # routers, persistence, redis, clients
│       ├── api/           # handlers d'errors (RFC 9457) i correlation id
│       └── health/        # adaptadors, router i cablejat
├── tests/
│   ├── unit/              # domini i application, amb fakes
│   ├── integration/       # API amb httpx + ASGITransport
│   ├── architecture/      # regles de dependències entre capes
│   ├── fakes/             # ports en memòria per als tests
│   ├── fixtures/          # respostes enregistrades de NASA/meteo, dades geo
│   ├── factories/         # usuaris, esdeveniments, missatges, fites
│   └── moderation_dataset/# conjunt d'avaluació de la moderació de text (ca/es/en)
├── pyproject.toml
└── uv.lock
```

`alembic/` (migracions) i `.env.example` arribaran amb la persistència.

### Afegir una funcionalitat

El mòdul `health` és l'exemple de referència. Per a un mòdul nou `<nom>`:

1. **Domini** (`app/domain/<nom>/`): entitats/value objects a `models.py` i els ports a `ports.py` (p. ex. `HealthReport` i el protocol `HealthCheck`).
2. **Application** (`app/application/<nom>/`): el service que usa els ports (`HealthService`), sense FastAPI.
3. **Infrastructure** (`app/infrastructure/<nom>/`): els adaptadors que implementen els ports (`checks.py`), el provider `get_<nom>_service` amb `@lru_cache` i `<Nom>ServiceDep` (`dependencies.py`); si el service necessita un recurs creat al lifespan (engine, Redis, client HTTP), el provider rep `HTTPConnection` i el llegeix d'`app.state`, com fan `health` i `auth` (ADR-0017), i el router amb el seu model de resposta (`router.py`).
4. Registra el router a `create_app()` (`app/main.py`).
5. **Tests** primer (TDD estricte, test `test:` en vermell abans del `feat:`): unitaris amb fakes (`tests/fakes/`), integració de l'API amb `dependency_overrides`; el test d'arquitectura continua verificant les capes.

## Errors

Contracte d'errors únic ([ADR-0018](../obsidian_vault/decisions/0018-errors-rfc-9457-amb-codis-estables.md)). El codi de domini i d'application llença errors tipats amb un `code` estable (`SCREAMING_SNAKE`, p. ex. `EVENT_NOT_FOUND`); només `infrastructure` coneix HTTP, així que no hi ha cap `HTTPException` fora d'ella.

| Error | Capa | Status |
|---|---|---|
| `NotFoundError` | `domain/shared/errors.py` | 404 |
| `ConflictError` | `domain/shared/errors.py` | 409 |
| `ValidationError`, `BusinessRuleViolation` | `domain/shared/errors.py` | 422 |
| `UnauthorizedError` | `application/shared/errors.py` | 401 |
| `ForbiddenError` | `application/shared/errors.py` | 403 |
| `ExternalServiceError` (proveïdor extern caigut, sense cache) | `application/shared/errors.py` | 503 |
| Altres `DomainError` / `ApplicationError` | | 400 |

```python
raise NotFoundError("EVENT_NOT_FOUND", "Event 42 does not exist")
raise UnauthorizedError("INVALID_SESSION")  # el missatge per defecte és el code
```

`DomainError(code, message=None)` i `ApplicationError(code, message=None)` comparteixen signatura; `message` és tècnic (logs i `detail`) i mai es mostra a l'usuari: el frontend tradueix pel `code`. El status es resol a `infrastructure/api/error_handlers.py` (`STATUS_BY_ERROR`, recorrent l'MRO de la classe), de manera que una subclasse nova hereta el del pare.

Tot error es respon com a `application/problem+json` (RFC 9457):

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "Event 42 does not exist",
  "instance": "/api/events/42",
  "code": "EVENT_NOT_FOUND",
  "correlation_id": "5c0e0b8e-6d57-4f7b-9d0e-0d6a1f6f4c11"
}
```

- `title` és la frase HTTP estàndard; `type` sempre és `about:blank`.
- Errors de validació de la petició: 422, `code` `VALIDATION_ERROR` i `errors[]` amb un `{field, message, type}` per camp (les branques d'una unió de Pydantic, com `x.int`, es retallen a `x`). Els errors 5xx es registren amb `warning`.
- Rutes inexistents i altres errors HTTP conserven el seu status amb `NOT_FOUND`, `METHOD_NOT_ALLOWED` o `HTTP_<status>`.
- Excepcions inesperades: 500 `INTERNAL_ERROR` amb un `detail` genèric; cap traça ni nom de classe surt del servidor (va al log amb el `correlation_id`).
- **Correlation id:** la capçalera `X-Correlation-ID` s'afegeix a totes les respostes. Un valor entrant només es reutilitza si compleix `[A-Za-z0-9._-]{1,128}`; si no, es genera un `uuid4`. El mateix id surt al cos com a `correlation_id`.

Afegir un codi: llença la classe existent amb el `code` nou des de `domain`/`application`, registra'l al [catàleg de codis](../.agents/skills/gestio-errors/references/cataleg-codis.md) i afegeix-ne els textos ca/es/en al frontend. Mai es reanomena un `code` publicat.

## Planificador

APScheduler (`AsyncIOScheduler`) s'executa dins del procés de l'API: s'inicia al *lifespan* de FastAPI i s'atura a l'aturada. No hi ha *job store*: les tasques es registren a l'arrencada.

| Variable | Per defecte | Significat |
|---|---|---|
| `SCHEDULER_ENABLED` | `true` | amb `false` no s'inicia el planificador ni apareix a `/api/health` |
| `SCHEDULER_TIMEZONE` | `UTC` | fus horari IANA del planificador |
| `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` | `300` | segons entre execucions de la tasca de recordatoris d'esdeveniments (> 0) |
| `STORIES_PURGE_INTERVAL_SECONDS` | `900` | segons entre execucions de la purga de les publicacions de 24 h caducades (> 0) |

**Registrar una tasca** (l'únic lloc): afegeix una línia a `register_jobs` de `app/infrastructure/scheduler/jobs.py`, amb el port `JobScheduler` (`app/domain/scheduler/ports.py`):

```python
def register_jobs(scheduler: JobScheduler) -> None:
    scheduler.add_interval_job("purge-expired-posts", purge_service.run, seconds=3600)
```

- La tasca és una `async def` sense arguments (construeix-ne el service amb els mateixos providers que l'API, [ADR-0017](../obsidian_vault/decisions/0017-injeccio-de-dependencies-i-services-singleton.md)); s'executa al bucle d'esdeveniments, per tant no ha de bloquejar.
- Cada tasca s'executa amb `max_instances=1` i `coalesce=True`: una tasca lenta no se solapa amb si mateixa i les execucions perdudes es fusionen.
- Una excepció es registra al log (JSON, camp `job` amb el nom) i no atura ni el planificador ni l'API.
- `/api/health` informa del component `scheduler` mentre està activat.
- Se suposa un únic procés d'API; amb diverses rèpliques caldria un bloqueig distribuït.

Els logs (també els d'uvicorn) s'escriuen a stderr com un objecte JSON per línia, amb `correlation_id` quan n'hi ha (`app/infrastructure/logging.py`). Un `SCHEDULER_TIMEZONE` desconegut falla a l'arrencada amb un error de configuració.

## Contractes de servei (Spotwise, grup 21B)

- **Proveïm:** `GET /api/events/active` i `GET /api/events/upcoming` retornen els esdeveniments astronòmics rellevants (títol, descripció breu, categoria com `lunar`, `solar`, `meteor_shower`).
- **Consumim:** la cerca d'espais de Spotwise (biblioteques i cafeteries de Barcelona) per suggerir punts de trobada als esdeveniments.

## Executar i testejar

Prerequisit: [`uv`](https://docs.astral.sh/uv/). La versió de Python (3.14.9) la fixa `.python-version` i `uv` la instal·la si cal.

```bash
cd backend                    # des de l'arrel del repositori
uv sync                       # instal·la les dependències (entorn virtual a .venv)
uv lock --check               # verifica que uv.lock està al dia amb pyproject.toml
uv run ruff check .           # lint
uv run ruff format --check .  # comprova el format sense modificar fitxers
uv run mypy .                 # tipatge estricte
uv run lint-imports           # contractes d'arquitectura (import-linter)
uv run bandit -c pyproject.toml -r app -ll --ignore-nosec  # seguretat del codi (falla amb gravetat mitjana o alta)
uv export --frozen --no-dev --no-emit-project -o /tmp/requirements.txt  # dependències de producció (amb hashes i ==, que --require-hashes comprova)
uv run pip-audit -r /tmp/requirements.txt -s osv --require-hashes --disable-pip  # vulnerabilitats conegudes (OSV)
uv run pytest                 # tests (amb cobertura)
uv run pytest -n auto         # igual, en paral·lel (una base de dades i un índex de Redis per worker)
uv run pytest -p randomly --randomly-seed=<llavor>  # reprodueix una fallada d'ordre (llavor a la primera línia de la sortida)
uv run pytest -m quarantine   # només els tests en quarantena (@pytest.mark.quarantine(reason="TG-NNN ..."))
uv run uvicorn app.main:app --reload  # arrenca l'API (http://127.0.0.1:8000/api/docs)
```

- Les dependències s'afegeixen amb `uv add` / `uv add --dev` i versió exacta (`==`); no s'usa `pip`.
- Tota la configuració (ruff, mypy, pytest, cobertura) és a `pyproject.toml`.

L'stack complet (API, PostgreSQL/PostGIS, Redis, moderació) s'arrenca amb Docker Compose des de [`../infra`](../infra/README.ca.md). Copia `.env.example` a `.env`; els secrets reals mai es versionen.

## Integració contínua

El workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) executa el job `backend` a cada pull request cap a `develop` o `main` i a cada push a `develop` o `main`. En una PR només s'executa si han canviat `backend/**` o el propi workflow; si no, el job queda com a omès (*skipped*) i no bloqueja la PR. Un push nou a la mateixa PR cancel·la l'execució anterior.

Ordres exactes (des de `backend/`, les mateixes que el workflow):

```bash
cd backend                                 # des de l'arrel del repositori
uv sync --locked                           # falla si uv.lock no està al dia
uv run ruff check .                        # lint
uv run ruff format --check .               # format
uv run mypy .                              # tipatge estricte
uv run lint-imports                        # contractes d'arquitectura (import-linter)
uv run pytest --cov-report=xml:coverage.xml  # tests + informe de cobertura
```

- **Cobertura:** l'informe es publica com a artefacte `backend-coverage` (`coverage.xml`). Per descarregar-lo: GitHub → pestanya **Actions** → l'execució → secció **Artifacts** al final de la pàgina de resum.
- **Serveis:** PostgreSQL (PostGIS 18) i Redis 8 s'aixequen sols com a service containers a la CI. No cal Docker Compose ni `.env`.

## Redis

Redis només és una cache amb TTL i el bus pub/sub del xat WebSocket; no hi viu res que hagi de sobreviure (la font de veritat és PostgreSQL). El client asíncron es crea al `lifespan` de FastAPI i es tanca en aturar l'aplicació. Configuració (vegeu `.env.example`):

- `REDIS_HOST`, `REDIS_PORT`: adreça del servidor (`redis://host:port/db`).
- `REDIS_DB` (opcional, 0..15, per defecte 0): base de dades lògica. Els tests fan servir la 15 i, amb pytest-xdist, una per worker (15, 14...).
- `CACHE_DEFAULT_TTL_SECONDS`: TTL per defecte en segons (3600 si no es defineix).
- `REDIS_SOCKET_TIMEOUT_SECONDS`: timeout de connexió i de socket en segons (2 si no es defineix); un Redis penjat es comporta com un miss.

Per executar un Redis local: `docker run -d --name perseida-redis -p 6379:6379 redis:8` i `REDIS_HOST=localhost`.

**Ports** (`app/domain/shared/ports.py`): `Cache` (`get`, `set` amb un `ttl_seconds` opcional per clau) i `PubSub` (`publish`, `subscribe`). Els adaptadors Redis són a `app/infrastructure/cache/`; s'injecten amb `CacheDep` i `PubSubDep` (també funcionen en endpoints WebSocket).

**Cache lazy:** `get_or_load(cache, key, load, adapter, ttl_seconds=None)` (`app/application/shared/cache.py`) retorna el valor de la cache o crida `load`, el desa i el retorna. Si Redis cau, `RedisCache` registra un avís i es comporta com una fallada, de manera que la dada s'obté igualment de la font (cap HTTP 500).

**Claus del xat:** `ratelimit:chat:<user_id>` i `chat:republished:<author_id>:<client_message_id>`, i el canal `room:chat:event:<event_id>` (vegeu [Xat d'esdeveniment](#xat-desdeveniment)).

**Convenció de claus:** qui crida fa servir `<domini>:<id>` i l'adaptador ho desa com `cache:<domini>:<id>`, p. ex. `cache:apod:2026-10-05`. Cada funcionalitat tria el seu TTL.

**Pub/sub:** `async with pubsub.subscribe(canal) as missatges:` dona els missatges publicats després d'entrar al bloc; tots els subscriptors del canal reben cada missatge i els d'altres canals no. Si Redis falla es llança `ExternalServiceError` (`PUBSUB_UNAVAILABLE`, HTTP 503).

Els tests d'integració (`tests/integration/test_redis.py`) s'executen si hi ha `REDIS_HOST`; la CI aixeca Redis 8.

## APOD (NASA)

`GET /api/apod` retorna la imatge astronòmica del dia de la NASA; `GET /api/apod?date=AAAA-MM-DD`, la d'aquella data. L'adaptador (`app/infrastructure/apod/nasa_provider.py`) la busca en aquest ordre:

1. **Redis** (`cache:apod:<data>`, TTL 24 h).
2. **PostgreSQL** (taula `apod`, una fila per data): s'hi desa cada APOD rebut de la NASA, i si hi és, es torna a posar a Redis.
3. **NASA**: la resposta es desa a PostgreSQL i a Redis. L'API de la NASA (`https://api.nasa.gov/planetary/apod`) ja no retorna l'APOD real (vegeu a sota), així que l'adaptador llegeix primer el **feed RSS** `https://science.nasa.gov/feed/apod-basic/` (no documentat; només conserva els últims **30 dies**, ignora qualsevol filtre de data i aquí no porta vídeos) i, si falla, l'API JSON com a alternativa (p. ex. dates de més de 30 dies).

Sense data, es busca el d'avui (UTC) a Redis i PostgreSQL; si no hi és, es demana a la NASA l'últim publicat. Si la NASA falla (error, timeout o resposta inservible), es retorna la dada guardada: l'APOD d'aquella data o, per a avui, l'últim desat. Sense res guardat, la resposta és 503 `APOD_UNAVAILABLE`. Si Redis cau, la petició continua amb PostgreSQL i la NASA.

Perquè no es cridi la NASA a cada petició, dues respostes es guarden a Redis **15 minuts** (`RETRY_AFTER_SECONDS`): el resultat d'avui mentre la NASA encara no l'ha publicat (`cache:apod:today:<data>`) i una crida fallida a la NASA (`cache:apod:unavailable:<data|latest>`), que no es repeteix fins que caduca.

Configuració (`.env`):

| Variable | Per defecte | Significat |
|---|---|---|
| `NASA_API_KEY` | (obligatòria) | Clau d'[api.nasa.gov](https://api.nasa.gov). En local val `DEMO_KEY` (amb límit de peticions). S'envia a la capçalera `X-Api-Key`, mai a la URL, perquè no surti als logs. |
| `NASA_CONNECT_TIMEOUT_SECONDS` | `3` | Timeout de connexió |
| `NASA_TIMEOUT_SECONDS` | `10` | Timeout total d'una petició (sense reintents) |
| `NASA_APOD_FEED_URL` | `https://science.nasa.gov/feed/apod-basic/` | Feed RSS de l'APOD (es prova primer). Opcional, només https. |
| `NASA_APOD_API_URL` | `https://api.nasa.gov/planetary/apod` | API JSON de la NASA (alternativa). Opcional, només https. `NASA_API_KEY` s'envia a aquesta URL: apunta-la només a un host de confiança. |

L'API no arrenca sense `NASA_API_KEY`. En producció ve del secret de GitHub `NASA_API_KEY`; mai facis commit d'una clau real.

> Ara mateix l'API de la NASA respon amb un farciment en lloc de l'APOD (el logotip de NASA Science i un text genèric, observat el 2026-10-21; l'APOD s'ha mudat a science.nasa.gov). Per això el feed RSS va primer. El client continua rebutjant el farciment (també al feed), així que mai es desa.
>
> Límits del feed: només es guarden imatges (`.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`); una entrada de vídeo es descarta (`APOD_UNAVAILABLE` si l'API tampoc pot respondre). La data d'una entrada és el dia UTC de la publicació i el text d'`explanation` i `copyright` es converteix d'HTML a text pla. La fallada d'una crida es guarda 15 minuts només quan fallen el feed **i** l'API.

## Fitxa d'un esdeveniment (TG-55)

`GET /api/events/{event_id}/details?lang=&lat=&lon=` (públic) retorna les dades tècniques i una explicació física curada d'un esdeveniment ([ADR-0043](../obsidian_vault/decisions/0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura.md)). `EventResponse` i el contracte amb Spotwise no canvien: la fitxa és una resposta a part, una unió discriminada per `category` (`launch`, `lunar`, `meteor_shower`, `solar`) on tots els camps hi són sempre i poden ser `null`. `lang` és `ca`, `es` o `en` (per defecte `en`); `lat` i `lon` (tots dos o cap, si no 422) només importen en els eclipsis solars. 404 `EVENT_NOT_FOUND`.

- **Una font que falla no fa fallar la fitxa:** una Lluna fora de les efemèrides, l'USNO caigut o un valor fora de rang surten com a `null` amb un avís i la resposta és 200. Unes dades tècniques d'una altra categoria que la de l'esdeveniment són un error nostre: 500 `INTERNAL_ERROR`.
- **D'on surten les dades:** llançaments (coet, proveïdor, estat, missió, òrbita, plataforma) de la mateixa crida de Launch Library 2 que l'esdeveniment; Lluna calculada en llegir amb Skyfield i les efemèrides del repositori (sense xarxa; fora del 2026-2030 no hi ha camps lunars); pluges de meteors del `technical_data` desat a l'esdeveniment; tipus d'eclipsi solar del títol de l'USNO i la vista local de l'USNO.
- **Vista local d'un eclipsi:** `GET https://aa.usno.navy.mil/api/eclipses/solar/date` (sense clau) per al lloc arrodonit a 1 decimal (uns 11 km), a la cache de Redis 7 dies amb la clau `eclipse:local:<data>:<lat>:<lon>`, una sola crida per clau alhora i una marca de fallada de 60 s. Si l'USNO falla, la fitxa surt sense dades locals. La durada és la de l'eclipsi visible al lloc, no la de la totalitat. L'obscuració és una fracció de 0 a 1 i la durada, en segons.
- **Mantenir les dades:** `app/infrastructure/events/data/meteor_showers.json` té les nou pluges principals de cada any, copiades de la taula 5 del [calendari de la IMO](https://www.imo.net/files/meteor-shower/cal2026.pdf) (AR/Dec del radiant en graus, velocitat, índex de població). Per afegir un any, copia'n la taula 5 (la constel·lació del radiant es va derivar una vegada de l'AR/Dec amb Skyfield; les Perseides es desen com a `Per` per decisió). `app/infrastructure/events/data/event_explanations.json` té les explicacions en ca/es/en com a text pla (mai generades en execució); una clau que no hi és cau a la del pare (`solar.x` a `solar`) i el fitxer es valida en arrencar.
- **Privadesa i límits:** el `lat`/`lon` de l'usuari no arriben als logs (la línia d'accés d'uvicorn de `/api/events` es registra sense la query string, els avisos de l'aplicació no inclouen el lloc i NPM desactiva els logs d'accés i d'error a les rutes d'esdeveniments). Els endpoints d'esdeveniments mantenen el límit d'entrada compartit de 600 peticions per minut amb ràfega de 100. USNO té un sostre operatiu provisional de sortida del backend per procés de 30 crides per minut amb ràfega de 5, compartit entre els clients i sense dependre de la IP ni de les coordenades; no hi ha cap quota numèrica oficial publicada per USNO i les lectures resoltes des de la cache no consumeixen crides (vegeu `infra/README.ca.md`).
- **Cap variable d'entorn nova.** La migració `73b992c432d4` afegeix la columna JSONB nul·lable `astronomical_events.technical_data`.

## Punts de trobada (Spotwise)

`GET /api/meeting-points?profile=watch_party|study&lat=…&lon=…` recomana espais de Spotwise (biblioteques i cafeteries) a prop de la usuària (TG-352). Contracte: `obsidian_vault/arquitectura/contracte-spotwise.md`. Cal sessió (401 `INVALID_SESSION`, 403 si el compte és suspès o esborrat).

- La ubicació s'arrodoneix a 3 decimals (uns 100 m). Es demana a Spotwise amb el perfil (`watch_party`: `grup=true`; `study`: `silenci=silencios`, `endolls=molts`, `endolls=pocs`) i Perseida es queda amb els espais a 1.500 m com a màxim que confirmen el perfil: aptes per a grups i amb wifi per a `watch_party`, silenciosos per a `study` (els endolls només són una preferència). Els valors sense vots (`null`) no compten com a confirmats; es conserva l'ordre de Spotwise.
- El resultat es desa a Redis **5 minuts** per perfil i ubicació arrodonida (`cache:meeting_points:<perfil>:<lat>:<lon>`).
- Si Spotwise falla (temps d'espera, connexió, 4xx/5xx o un cos que no és una llista JSON) es respon 503 `MEETING_POINTS_UNAVAILABLE`, mai un 500, i no es desa res. Un espai invàlid es descarta i es registra al log.
- Com a màxim arriben 60 crides per minut a Spotwise (finestra lliscant, per procés: un sol client creat al lifespan, ADR-0003); per sobre es respon 503 `MEETING_POINTS_UNAVAILABLE` sense cridar-lo.
- Sense `SPOTWISE_API_TOKEN` es serveix la resposta d'exemple del document de Spotwise (mock, `app/infrastructure/meeting_points/spotwise_examples.json`): en local i a la CI mai es crida Spotwise.

| Variable | Per defecte | Significat |
|---|---|---|
| `SPOTWISE_API_TOKEN` | (buida: mock) | Token que Spotwise ens passa per privat. S'envia a la capçalera `Authorization: Token …`, mai a la URL ni als logs. En producció ve del secret de GitHub `SPOTWISE_API_TOKEN`; mai en facis commit. |
| `SPOTWISE_URL` | `http://nattech.fib.upc.edu:40420` | URL base de Spotwise (Spotwise només serveix HTTP) |
| `SPOTWISE_TIMEOUT_SECONDS` | `5` | Temps d'espera de cada petició (el que recomana Spotwise) |

## Worker i client de moderació (TG-81, TG-101)

L'API arrenca un worker de moderació (`app/application/moderation/worker.py`) com a tasca del `lifespan`. Treu la cua `moderation_queue` d'un en un, per ordre d'arribada, i aplica el veredicte del servei intern `moderation` (client a `app/infrastructure/moderation`). Amb `MODERATION_ENABLED=false` (per defecte, i a producció fins que hi hagi la cua de revisió humana) aprova el contingut encuat sense cridar el servei. Encès, és fail-closed: res no s'aprova sense veredicte. Els logs no porten contingut. Contracte i comportament: `obsidian_vault/arquitectura/components/moderation.md` i `obsidian_vault/arquitectura/model-de-domini.md`.

| Variable | Per defecte | Significat |
|---|---|---|
| `MODERATION_URL` | `http://moderation:8000` | URL base `http` o `https`. Es rebutgen en carregar els ajustos: port o host invàlid, port 0, query, fragment, credencials o un espai inicial |
| `MODERATION_TIMEOUT_SECONDS` | `10` | Termini total d'una petició, sense l'espera del torn. Positiu i finit; el valor encara no està validat |
| `MODERATION_ENABLED` | `false` | `true` avalua el contingut encuat amb el servei `moderation`; `false` l'aprova sense cridar el servei |

## Avaluació de la moderació de text (TG-101)

`scripts/evaluate_moderation.py` envia d'una en una les frases de `tests/moderation_dataset/text.jsonl` al servei `moderation` i escriu un informe en Markdown amb les deteccions i els falsos positius per idioma i grup. S'executa a mà, mai a la CI, amb el servei en marxa.

Per exposar el servei en local:

```bash
docker run -d --name perseida-moderation-eval --cpus 1 --memory 2300m --memory-swap 2300m -p 127.0.0.1:8000:8000 perseida-moderation:latest
```

Espera que `http://127.0.0.1:8000/health` respongui 200 abans d'executar l'script.

```bash
cd backend                    # des de l'arrel del repositori
uv run python -m scripts.evaluate_moderation   # opcions: --dataset PATH, --url URL
```

Després d'executar-lo, elimina el contenidor:

```bash
docker rm -f perseida-moderation-eval
```

- La URL per defecte és `http://127.0.0.1:8000`. El Docker Compose no publica cap port de `moderation`, de manera que cal arrencar un contenidor a part amb la imatge construïda en local (`perseida-moderation:latest`). El port 8000 ha d'estar lliure (l'API el fa servir per defecte).
- Cada petició fa servir `MODERATION_TIMEOUT_SECONDS`.
- No hi ha llindar d'aprovació i la categoria retornada no es puntua. Les peticions sense veredicte es compten a part i fan que el codi de sortida sigui 1.
- Xifres vigents i límits: `obsidian_vault/arquitectura/components/moderation.md`.

## Notificacions push (FCM, TG-73)

L'API envia notificacions push als dispositius Android amb Firebase Cloud Messaging i `firebase-admin` 7.7.0 (decisió: `obsidian_vault/decisions/0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens.md`; proveïdor: `obsidian_vault/arquitectura/serveis-externs.md`). L'app registra el token FCM de cada dispositiu; el xat directe és el primer consumidor (quan el destinatari no té cap WebSocket obert).

| Endpoint | Què fa |
|---|---|
| `POST /api/devices` | Cos `{token, platform}` (`android` o `ios`). Registra o renova el token del dispositiu de l'usuari de la sessió; respon 200 `{id, platform}`. Idempotent: si el token era d'un altre usuari, passa a aquest |
| `POST /api/devices/unregister` | Cos `{token}`. Esborra el token; 204 sempre (un token desconegut o d'un altre usuari també respon 204) |
| `POST /api/auth/logout` | Cos opcional `{device_token}`: a més de tancar la sessió, dona de baixa aquest dispositiu. Sempre 204: un `device_token` que no és text s'ignora, i si la baixa falla no es dona de baixa (va per `google_sub` i no depèn de l'estat del compte: un compte suspès o esborrat també es dona de baixa), però el logout respon 204 igualment |
| `POST /api/admin/devices/push-test` | Cos `{user_id, title, body}`. Envia un push de prova a tots els dispositius de l'usuari. Només rol admin: 200 `{sent}`, 403 `INSUFFICIENT_ROLE`, 503 `PUSH_UNAVAILABLE` si FCM no respon |

Tots exigeixen sessió (401 `INVALID_SESSION`) i validen el cos (422 `VALIDATION_ERROR`).

- Un token que FCM declara mort (`UNREGISTERED` o `INVALID_ARGUMENT`) es purga; qualsevol altre error per token (quota, servidor, credencials) el conserva. Els enviaments van en trossos de 500, amb temps d'espera i sense reintents (best effort).
- Un push del xat directe porta com a títol el nom del remitent (`Perseida` si no es troba), com a cos el text tallat a 100 caràcters i com a dades `conversation_id`.
- Sense `FCM_CREDENTIALS_JSON`, o amb un JSON invàlid, l'API arrenca igualment amb un enviador que no envia res i deixa un sol avís al log.
- Els logs mai porten un token complet (només els últims 6 caràcters) ni les credencials.
- No cobert (fora d'abast): límit de dispositius per usuari, *rate limit*, iOS (APNs).

| Variable | Per defecte | Significat |
|---|---|---|
| `FCM_CREDENTIALS_JSON` | (buida: push desactivat) | JSON del compte de servei de Firebase **en una sola línia**. Secret: mai en facis commit. En producció ve del secret de GitHub `FCM_CREDENTIALS_JSON` |
| `FCM_TIMEOUT_SECONDS` | `10` | Temps d'espera de cada crida a FCM |

## Recordatoris d'esdeveniments (TG-75)

La tasca `event-notifications` (registrada a `register_jobs`, `app/infrastructure/scheduler/jobs.py`) executa `EventNotificationService.run()` cada `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` segons (`300` per defecte, ha de ser > 0) i envia un push a qui vol saber de cada esdeveniment dels propers 7 dies, una sola vegada per antelació (1 h, 1 d o 7 d) i en el seu idioma. No llança mai: un error en un esdeveniment o en un usuari es registra i la resta continua. Decisió i regles: `obsidian_vault/decisions/0040-recordatoris-d-esdeveniments-amb-el-planificador.md`.

- **Qui:** usuaris actius amb almenys un dispositiu registrat que estiguin subscrits a l'esdeveniment, amb una preferència desada que hi coincideixi (categoria i radi) o que mai n'hagin desat cap (per defecte: totes les categories, 1 dia). Una preferència desada sense categories (notificacions apagades) no rep mai l'avís, encara que estigui subscrit.
- **Una vegada:** cada avís es reclama a `event_notification_deliveries` (`UNIQUE (user_id, event_id, lead_time)`) abans d'enviar-lo; un enviament fallit, o que no arriba a cap dispositiu, es marca `failed` i no es reintenta.
- **Esdeveniments:** la tasca els llegeix amb `EventService.upcoming(7)`, amb el mateix cache de Redis i TTL que l'API (no crida les fonts més sovint).
- **Endpoint de prova:** `POST /api/admin/events/{event_id}/push-test` (rol admin) envia l'avís només als dispositius de l'administrador que crida, en el seu idioma i amb l'antelació que toca ara (o 1 dia), i no registra res. Respon 200 `{sent}`, 404 `EVENT_NOT_FOUND`, 403 `INSUFFICIENT_ROLE`, 503 `PUSH_UNAVAILABLE`.

La tasca `stories-purge` executa `StoryService.purge_expired()` cada `STORIES_PURGE_INTERVAL_SECONDS` segons (`900` per defecte, ha de ser > 0): esborra les publicacions de 24 h caducades, sigui quin sigui el seu estat, i la seva imatge; si la imatge no es pot esborrar, la publicació es conserva i la propera execució ho torna a provar (TG-68).

## Quiz diari

Una pregunta d'astrofísica per dia UTC, la mateixa per a tothom, en català, castellà o anglès (TG-60). Contracte: `obsidian_vault/arquitectura/contracte-quiz.md`.

| Endpoint | Què fa |
|---|---|
| `GET /api/quiz/today?lang=ca\|es\|en` | La pregunta d'avui, sense la solució. Sense `lang`, l'idioma preferit de l'usuari. Si l'usuari ja ha respost, `result` porta el seu resultat |
| `POST /api/quiz/today/answer` | Desa la resposta (`date`, `question_id`, `chosen_option` 0-3) i retorna si és correcta, l'opció correcta, l'explicació i la font. 201; 409 `QUIZ_ALREADY_ANSWERED` o `QUIZ_EXPIRED`; 422 `QUIZ_QUESTION_MISMATCH` |

Tots dos demanen sessió (401 `INVALID_SESSION`).

- **Banc:** 100 preguntes a `alembic/seed/quiz_questions.json`, cadascuna amb un `id` UUIDv7 fix, 4 opcions, la correcta, una explicació i una font https, en els tres idiomes. La migració `a6e1d58c0b92` les carrega a `quiz_questions` i `quiz_question_translations`; `tests/unit/infrastructure/quiz/test_quiz_seed.py` valida el fitxer. Desfer el seed conserva les preguntes a què apunten respostes o dies, així que no es perd cap resposta; tornar-lo a aplicar recupera la resta amb els mateixos id.
- **Pregunta del dia:** la primera petició d'un dia desa la seva pregunta a `quiz_days`, i aquell dia la manté. És la primera pregunta que encara no ha sortit (en ordre de `position`) o, si ja han sortit totes, la que fa més temps que va sortir (`next_question` a `app/domain/quiz/rules.py`). Així cap pregunta es repeteix en tants dies com preguntes té el banc, i quan el banc creix les noves surten abans de cap repetició.
- **Cache:** `cache:quiz:daily:<data>:<idioma>` a Redis fins a mitjanit UTC. Si no es pot llegir la cache, la pregunta es llegeix de PostgreSQL. Amb Redis caigut tampoc es pot comprovar la sessió, així que els endpoints responen 503 `SESSION_UNAVAILABLE` (ADR-0008).
- **Respostes:** `quiz_answers`, una per usuari i dia (restricció única `uq_quiz_answers_user_id`, també amb dues peticions alhora).
- **Afegir preguntes:** afegeix-les al final del fitxer JSON **i** crea una migració de dades nova que les insereixi després de l'última posició. Editar només el fitxer no canvia una base de dades ja migrada, i reordenar-lo canvia el calendari.

## Autenticació

L'app inicia la sessió amb Google (OAuth2 + PKCE) i envia l'`id_token` de Google al backend, que mai rep el codi d'autorització ni desa cap contrasenya ([ADR-0008](../obsidian_vault/decisions/0008-google-oauth2-pkce-jwks-i-sessio-propia.md)). El backend en comprova el token i emet una sessió pròpia.

**Flux:**

1. `POST /api/auth/google` amb `{"id_token": "<token de Google>", "language": "ca"}` (`language` és opcional).
2. `GoogleJwksVerifier` comprova la signatura RS256 amb les claus públiques de Google (JWKS, en memòria durant 1 hora; un `kid` desconegut provoca una descàrrega nova, com a màxim un cop per minut), l'emissor, l'audiència (un dels clients de `GOOGLE_CLIENT_IDS`), la caducitat i que el correu estigui verificat. Si no: 401 `INVALID_GOOGLE_TOKEN`. Si Google no respon i no hi ha claus en memòria: 503 `IDENTITY_PROVIDER_UNAVAILABLE`.
3. El port `AccountGateway` dona d'alta el compte al primer accés i retorna el seu estat: suspès o banejat → 403 `ACCOUNT_SUSPENDED`; esborrat → 403 `ACCOUNT_DELETED`.
4. El backend emet dos JWT signats amb HS256 i `JWT_SECRET`: un access token (15 minuts) i un refresh token (30 dies), amb les claims `sub` (el `google_sub`), `jti` (únic per token), `sid` (identificador de sessió, compartit per l'access i el refresh d'un parell i mantingut per `refresh`), `type` (`access` o `refresh`), `iat` i `exp`. Cadascun es registra a Redis com a `session:<type>:<jti>` amb un TTL igual a la seva durada, i s'apunta a l'índex de l'usuari `user_sessions:<sub>` (membres `<sid>:<type>:<jti>`).
5. Resposta `200`: `{"access_token", "refresh_token", "token_type": "bearer", "expires_in"}` (`expires_in` en segons).

Un token és vàlid només si la signatura i la caducitat són correctes **i** la seva clau existeix a Redis. Esborrar la clau revoca el token a l'instant; si Redis es reinicia, les sessions es perden i els usuaris tornen a iniciar sessió amb Google. Si Redis no està disponible, els endpoints responen 503 `SESSION_UNAVAILABLE`.

**Renovació:** `POST /api/auth/refresh` amb `{"refresh_token": "..."}` retorna un parell nou i esborra el refresh anterior de Redis; tornar-lo a usar retorna 401 `INVALID_SESSION`.

**Configuració** (`.env.example`; `AuthSettings` a `app/infrastructure/auth/config.py`):

| Variable | Significat |
|---|---|
| `GOOGLE_CLIENT_IDS` | Audiències (`aud`) acceptades del token de Google: els clients OAuth de l'app (web, Android, iOS), separats per comes |
| `JWT_SECRET` | Clau HS256, d'almenys 32 caràcters; mai no se'n versiona una de real |
| `ACCESS_TOKEN_MINUTES` | Durada de l'access token (15 per defecte) |
| `REFRESH_TOKEN_DAYS` | Durada del refresh token (30 per defecte) |

**Protegir un endpoint:** afegeix `CurrentSessionDep`. Llegeix `Authorization: Bearer <access token>` i retorna les `SessionClaims`. Sense capçalera, amb un token invàlid o revocat, o amb un refresh token, respon 401 `INVALID_SESSION`.

```python
from app.infrastructure.auth.dependencies import CurrentSessionDep


@router.get("/me")
async def me(session: CurrentSessionDep) -> MeResponse:
    return MeResponse(google_sub=session.sub)  # sub is the user's google_sub
```

**Usuaris i alta (US #45).** El port `AccountGateway` l'implementa `UserAccountGateway` (`app/infrastructure/users/`), que delega a `UserService.sign_in` (`app/application/users/`):

- **Primer accés:** un `google_sub` que no existeix crea l'usuari (rol `user`, nom i avatar del perfil de Google). L'`language` opcional del cos del login (`ca`, `es` o `en`; qualsevol altre valor o l'absència vol dir `ca`) només es desa llavors. L'insert és `INSERT … ON CONFLICT DO NOTHING`, de manera que dos primers accessos simultanis deixen un sol usuari.
- **Accés recurrent:** no es crea cap usuari nou; s'actualitza `last_login_at`.
- **Correu d'un altre compte:** si el correu ja pertany a un usuari vinculat a un altre `google_sub`, 409 `EMAIL_ALREADY_REGISTERED` (les identitats no es vinculen automàticament).
- **Esborrat, suspès o banejat:** 403 i no es crea ni s'actualitza res; el `google_sub` d'un compte esborrat queda reservat.

**Usuari actual:** `GET /api/users/me` retorna `id`, `email`, `display_name`, `avatar_url`, `preferred_language` i `role` del propietari de la sessió. 401 `INVALID_SESSION` sense sessió vàlida; 403 `ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED` si el compte no es pot fer servir.

**Tancament de sessió:** `POST /api/auth/logout` (capçalera `Authorization: Bearer <token>`) revoca la sessió sencera, l'access i el refresh, amb el `sid` que comparteixen (`SessionStore.revoke_session`) i respon 204. És idempotent: un token caducat, invàlid o ja revocat, o cap token, també respon 204. La suspensió i el baneig (#78, #102) usen `SessionStore.revoke_all(sub)`; el refresh falla llavors amb 401 perquè la seva clau ja no hi és.

Als tests fes servir `FakeAccountGateway` (`tests/fakes/auth.py`); `tests/integration/test_auth_api.py` mostra el flux complet amb Google simulat amb `respx`.

Els codis d'error (`INVALID_GOOGLE_TOKEN`, `INVALID_SESSION`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`, `IDENTITY_PROVIDER_UNAVAILABLE`, `SESSION_UNAVAILABLE`, `EMAIL_ALREADY_REGISTERED`) són a `app/application/auth/errors.py` i al catàleg d'errors. Els tres que també llança `users` (`INVALID_SESSION`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`) es defineixen a `app/application/shared/error_codes.py` i `AccountStatus` a `app/domain/shared/account.py`, de manera que `auth` i `users` no s'importen mai entre ells a `domain` ni a `application` (`tests/architecture`); `main.py` els compon passant `UserAccountGateway` a `build_auth_service`.

## WebSocket (temps real)

`/api/ws` (`wss://` darrere nginx-proxy-manager) és l'endpoint de temps real del xat i dels esdeveniments, dins el mateix procés FastAPI i sobre el pub/sub de Redis ([ADR-0030](../obsidian_vault/decisions/0030-protocol-websocket-i-revocacio-per-pub-sub.md)). Les sales del xat d'esdeveniment són a [Xat d'esdeveniment](#xat-desdeveniment); les del xat directe són de la US #65.

**Handshake i autenticació.** El handshake no porta cap token ni paràmetre de consulta. El primer frame ha de ser `{"type":"auth","token":"<access token>"}`; si és vàlid i no està revocat, el servidor respon `{"type":"auth","payload":{}}`. Qualsevol altre primer frame, un token invàlid, caducat, de refresh o revocat, o no rebre cap frame en `WS_AUTH_TIMEOUT_SECONDS`, tanca amb 4401. El token no surt mai a la URL ni als logs. L'endpoint crida `AuthService.authenticate` directament (`CurrentSessionDep` usa `HTTPBearer`, que no funciona per WebSocket).

**Embolcall.** Tots els frames, en tots dos sentits, són JSON `{type, room?, payload, id}` (`app/domain/realtime/models.py`) amb `type` entre `auth`, `subscribe`, `unsubscribe`, `message`, `error`, `ping`, `pong`. `room` compleix `^[a-z0-9_-]+(:[a-z0-9_-]+)*$` (màxim 64) i viatja pel canal Redis `room:<room>`.

| El client envia | El servidor respon |
|---|---|
| `subscribe` (+`room`) / `unsubscribe` | Eco del mateix `type`, `room` i `id` amb `payload: {}`. Subscriure's dues vegades no duplica missatges; donar-se de baixa d'una sala desconeguda no és un error. |
| `message` (+`room`, `payload`) | Eco com a acusament; la resta de subscriptors de la sala el reben, l'emissor no. |
| `ping` | `pong` amb el mateix `id`. |
| `pong` | Res (resposta al `ping` del heartbeat del servidor). |

**Heartbeat.** Cada `WS_HEARTBEAT_SECONDS` el servidor envia un `ping`; si al tic següent no ha arribat cap `pong`, tanca amb 1001. En cada tic també comprova que l'access token encara existeix, de manera que una sessió caducada o revocada tanca amb 4401.

**Revocació.** `RedisSessionStore` publica `{"sid": ...}` (`null` per a `revoke_all`) a `session-revoked:<sub>` després de revocar; el WebSocket subscrit a aquest canal tanca a l'instant amb 4401 si el `sid` és el seu o `null`. Si la publicació falla (Redis caigut) la revocació del token es manté, es registra un avís i l'error no es propaga; el socket es tanca al tic de heartbeat següent.

**Errors.** Un frame incorrecte (no és JSON, surt de l'embolcall, `type` desconegut, `room` invàlida) rep un frame `error` i la connexió continua oberta. El `payload` és RFC 9457 (`type`, `title`, `status`, `detail`, `code`, `correlation_id`) amb codis estables (`app/application/realtime/errors.py`), el catàleg que reutilitzen #64 i #65: `VALIDATION_ERROR` (422), `UNKNOWN_FRAME_TYPE` (422), `NOT_SUBSCRIBED` (409, `message` a una sala on el client no és subscrit), `PUBSUB_UNAVAILABLE` (503, Redis caigut en subscriure o publicar), `INTERNAL_ERROR` (500), `FORBIDDEN` (403) i `RATE_LIMITED` (429). Codis de tancament: 4401 no autenticada, revocada o caducada; 1013 Redis falla a mitja connexió; 1011 error intern; 1003 frame binari; 1001 heartbeat sense resposta; 4429 massa connexions simultànies de l'usuari.

| Variable | Significat |
|---|---|
| `WS_AUTH_TIMEOUT_SECONDS` | Segons per enviar el frame `auth` (10 per defecte) |
| `WS_HEARTBEAT_SECONDS` | Interval del heartbeat en segons (30 per defecte) |
| `WS_MAX_ROOMS` | Màxim de sales per connexió (20 per defecte) |
| `WS_MAX_FRAME_BYTES` | Mida màxima d'un frame entrant en bytes (65536 per defecte) |
| `WS_SEND_TIMEOUT_SECONDS` | Màxim de segons per enviar un frame a un client (5 per defecte) |

Subscriure's a una sala nova passat `WS_MAX_ROOMS` es respon amb l'error `RATE_LIMITED` i la connexió continua oberta. Un frame més gran que `WS_MAX_FRAME_BYTES` es respon amb `VALIDATION_ERROR` (o tanca amb 4401 si és el primer frame) i no es processa. Un frame binari tanca amb 1003. Un client que no llegeix (un enviament que supera `WS_SEND_TIMEOUT_SECONDS`) es tanca amb 1013. La connexió d'un usuari que ja en té `WS_MAX_CONNECTIONS_PER_USER` es tanca amb 4429 en autenticar-se, sense enviar res; la resta de connexions de l'usuari no es toquen. El `correlation_id` dels errors és el de la petició del handshake (`X-Correlation-ID`) i també és als logs.

Al contenidor, uvicorn aplica `WS_MAX_FRAME_BYTES` abans que l'aplicació rebi el missatge i tanca els missatges massa grans amb el codi 1009; els errors d'aplicació descrits més amunt corresponen a servidors que no apliquen abans aquest límit.

`uvicorn` necessita una llibreria WebSocket (`websockets`, fixada a `pyproject.toml`); sense ella respon 404 al handshake. `tests/integration/test_websocket_uvicorn.py` comprova el 101 contra un servidor real. Altres proves: `tests/unit/application/test_realtime_session.py` (fakes), `tests/unit/infrastructure/realtime/` (TestClient) i `tests/integration/test_websocket_redis.py` (Redis real, dos clients, revocació i Redis caigut amb un proxy TCP que es pot tallar).

## Xat d'esdeveniment

Xat per esdeveniment astronòmic ([ADR-0033](../obsidian_vault/decisions/0033-xat-per-esdeveniment-sala-missatge-i-flux.md), nota del component [chat](../obsidian_vault/arquitectura/components/chat.md)): una sala per esdeveniment (0..1, es crea sota demanda), només per a les usuàries subscrites a l'esdeveniment. Els missatges es desen a PostgreSQL i es difonen en temps real pel WebSocket. L'enviament va pel WebSocket; l'API REST dona les sales i l'historial. Tots els endpoints demanen sessió; sense subscripció a l'esdeveniment responen `403 FORBIDDEN`.

| Endpoint | Què fa |
|---|---|
| `GET /api/chat/rooms` | Sales dels esdeveniments als quals està subscrita la usuària, cadascuna amb el darrer missatge (o `null`), de més nova a més antiga. L'app construeix la llista de sales amb això i `GET /api/me/subscriptions` |
| `PUT /api/events/{event_id}/chat/room` | Obre la sala de l'esdeveniment (la crea si cal); idempotent, sempre 200. 404 `EVENT_NOT_FOUND` |
| `GET /api/events/{event_id}/chat/messages` | Pàgina d'historial, del missatge més nou al més antic. `limit` d'1 a 50 (50 per defecte) i `before` (el `next_cursor` opac de la pàgina anterior). 422 `CHAT_INVALID_LIMIT` o `CHAT_INVALID_CURSOR` |

Cada missatge té `id`, `room_id`, `author {id, name}`, `text` (ja net pel servidor) i `sent_at`; `author.name` és el nom del perfil (pot ser `null`) i mai el correu.

**Sala del WebSocket.** `chat:event:<event_id>` (l'UUID en forma canònica), al canal de Redis `room:chat:event:<event_id>`. El client envia `subscribe` i després `message` amb `payload {"text": "...", "client_message_id": "<UUID>"}`; el `client_message_id` (UUID canònic, generat una sola vegada per missatge i reutilitzat en cada reintent) és obligatori. El servidor respon amb l'ack `{id, sent_at}` del missatge desat i envia el missatge complet a la resta de subscriptors de la sala (l'emissor no el rep una altra vegada). Errors: `VALIDATION_ERROR`, `NOT_SUBSCRIBED`, `FORBIDDEN`, `RATE_LIMITED`, `CHAT_MESSAGE_EMPTY`, `CHAT_MESSAGE_TOO_LONG` (màxim 1000 caràcters un cop net), `CHAT_IDEMPOTENCY_CONFLICT` (la mateixa clau amb una altra sala o un altre text) i `PUBSUB_UNAVAILABLE` (el missatge és desat però no s'ha pogut publicar; reintentar amb la mateixa clau el publica de nou). Quan la usuària es dona de baixa de l'esdeveniment, el servidor envia un frame `unsubscribe` de la sala.

**Flux d'un missatge.** Comprovació de l'esdeveniment i de la subscripció, neteja del text, comprovació d'idempotència, límit de freqüència, moderació, desat, publicació i ack; s'atura al primer error. El moderador és provisional (ho aprova tot) fins a #81.

| Variable | Significat |
|---|---|
| `CHAT_RATE_LIMIT_MESSAGES` | Missatges permesos per usuària i finestra (10 per defecte) |
| `CHAT_RATE_LIMIT_WINDOW_SECONDS` | Finestra en segons (10 per defecte) |
| `CHAT_MESSAGE_MAX_LENGTH` | Longitud màxima d'un missatge, d'1 a 1000 (1000 per defecte) |

**Claus i canals de Redis.** `ratelimit:chat:<user_id>` (comptador de finestra fixa, TTL = la finestra), `chat:republished:<author_id>:<client_message_id>` (10 s, perquè un reintent d'un missatge desat no es torni a difondre en bucle) i el canal `room:chat:event:<event_id>`.

**Provar-ho en local.**

```bash
cd infra && docker compose up -d db cache   # PostgreSQL i Redis (ports publicats per docker-compose.override.yml)
cd ../backend
cp .env.example .env                        # POSTGRES_HOST i REDIS_HOST són localhost; omple els secrets
uv run alembic upgrade head                 # crea les taules (event_chat_rooms, chat_messages, ...)
uv run uvicorn app.main:app --reload        # API a http://127.0.0.1:8000/api/docs, WebSocket a ws://127.0.0.1:8000/api/ws
```

Inicia sessió (`POST /api/auth/google`), subscriu-te a un esdeveniment (`PUT /api/events/{event_id}/subscription`), obre la sala (`PUT /api/events/{event_id}/chat/room`) i connecta un client WebSocket a `/api/ws`: primer frame `{"type":"auth","token":"<access token>"}`, després `{"type":"subscribe","room":"chat:event:<event_id>","payload":{},"id":"1"}` i un frame `message` a la mateixa sala amb `payload {"text":"Hola","client_message_id":"<UUID>"}` i un `id` nou.

## Testing i qualitat

- Piràmide de proves: ~60 % unitàries, ~30 % d'integració (PostgreSQL/PostGIS i Redis efímers, API amb `httpx.AsyncClient`, APIs externes simulades amb `respx`) i ~10 % E2E (Maestro a l'app mòbil i Playwright a l'admin; previst, US #361).
- Objectius de cobertura: domini ≥ 80 %, aplicació ≥ 70 %, codi nou de cada PR ≥ 90 % i global ≥ 80 % (imposats pel Quality Gate de SonarQube Cloud).
- Tests de contracte (TG-360): `tests/integration/test_api_contract.py` fa fuzzing de l'API amb schemathesis (necessita PostgreSQL i Redis; es salta sense `POSTGRES_HOST`/`REDIS_HOST`) i `tests/unit/infrastructure/test_openapi_copy.py` falla si `frontend/openapi/openapi.json` està desfasat. Es regenera amb `uv run python -m scripts.export_openapi` i després `pnpm api:generate` a `frontend/`.
- `test_every_revision_can_be_undone` (`tests/integration/test_alembic.py`) fa `downgrade` fins a `base`: **en local esborra la base de dades a la qual apunta `POSTGRES_HOST`**.
- Llindars de requisits no funcionals verificats amb tests: recursos en cache ≤ 200 ms, consultes de proximitat ≤ 150 ms, endpoints privats rebutgen peticions sense sessió vàlida (401/403).

## Convencions

- GitFlow: `main` (producció, dispara CD), `develop` (integració, CI), `feature/*`, `release/*`, `hotfix/*`. Cap push directe a `main`/`develop`.
- Tota PR cap a `develop` necessita CI en verd i l'aprovació d'una persona diferent de l'autora.
- Definition of Done: criteris d'acceptació complerts, subtasques tancades, integrada a `develop` amb una PR revisada i amb les comprovacions superades.

## Relacionat

[Frontend](../frontend/README.ca.md) · [Infraestructura](../infra/README.ca.md) · [Obsidian vault](../obsidian_vault/README.ca.md)

## Equip

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio

## Dades E2E del backend (TG-361)

Feu servir una base PostgreSQL/PostGIS i una instància Redis efímeres. Configureu
`APP_ENV=e2e`, `E2E_LOGIN_ENABLED=true`, `POSTGRES_DB=perseida_e2e` i
`REDIS_DB=15`; el host de PostgreSQL ha de ser `db` o loopback, i el de Redis
`cache` o loopback. Configureu la resta de variables de base de dades, Redis,
JWT, client de Google i NASA amb valors sintètics de prova. Executeu les
migracions amb `alembic upgrade head` i després `python -m app.infrastructure.e2e.seed` abans
d'arrencar l'API.

**El seed reinicia les taules mutables i buida la base Redis 15.** No l'apunteu
mai a dades que calgui conservar: comprovar el host no garanteix que el servei
sigui efímer. Torneu-lo a executar entre proves només amb les altres proves
aturades. L'esdeveniment i la sala tenen identificadors estables; l'esdeveniment
comença demà a les 12:00 UTC perquè continuï visible. El login de prova està
absent per defecte i l'arrencada de l'app el rebutja en producció. En mode E2E
es desactiven el refresc d'esdeveniments, el planificador, l'HTTP extern dels
clients del cicle de vida i FCM. Manteniu també l'entorn aïllat de la xarxa.

La URL de la imatge APOD apunta a loopback per evitar peticions externes; com
que encara no hi ha cap servidor HTTPS local d'imatges, la imatge no es mostra.
El text APOD està disponible. Aquesta dada no verifica la representació d'imatges.
