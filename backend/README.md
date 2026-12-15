# Perseida · Backend

**English** | [Català](README.ca.md) | [Español](README.es.md)

> 🚧 **Under construction.** The project is in its first sprint. The `health` module is the reference example, and asynchronous PostgreSQL persistence infrastructure is now implemented. Most other modules (auth, chat) are still pending.

Backend of **Perseida**, a multiplatform mobile app for astronomy outreach, exploration and tracking of astronomical events, built as a PES project (UPC-FIB). It exposes the REST API and real-time chat used by the mobile app and the admin panel, and integrates NASA Open APIs and other external providers.

## Responsibilities

A single FastAPI process integrates three responsibilities:

- **REST API** for the mobile app and the admin panel (Swagger/OpenAPI always in sync with the code).
- **WebSocket** for real-time chat (event rooms and 1-to-1), with Redis pub/sub.
- **Scheduler (APScheduler, in-process)** for periodic jobs: scheduled notifications, daily streak resets, and purge of expired content (24 h media posts).

Main functional areas: astronomical events (catalog, filters, map, subscriptions, `.ics` export), daily NASA content (APOD), gamification (streaks, achievements, daily quiz), community (follow, event chats, direct chats, photo voting), observation-zone recommendation (weather + light pollution + PostGIS), notifications (FCM), moderation and administration.

## Tech stack

| Area | Technology |
|---|---|
| Language | Python 3.14 |
| Framework | FastAPI (async) |
| ORM / migrations | SQLModel (SQLAlchemy) · Alembic (run automatically at container entrypoint) |
| Database | PostgreSQL 18 + PostGIS (source of truth) |
| Cache / pub-sub | Redis 8 (lazy cache with TTL; nothing persisted only here) |
| Scheduler | APScheduler |
| Auth | Google OAuth2 + PKCE · Google token validation via JWKS · own backend session (JWT) |
| Moderation | Local `moderation` microservice: SingGuard (text, plus spam rules) and Falconsai (images), designed for asynchronous moderation ([ADR-0041](../obsidian_vault/decisions/0041-moderacio-local-asincrona-amb-singguard-i-falconsai.md)); not yet used by any feature or deployed to production |
| Dependencies | `uv` (`uv.lock` committed) |
| Quality | `ruff` (lint + format, max complexity 10), `mypy` strict, SonarQube Cloud, `bandit` (code security), `pip-audit` (dependency vulnerabilities, OSV) |
| Tests | `pytest`, `pytest-asyncio`, `pytest-cov`, `pytest-randomly`, `pytest-xdist`, `httpx`, `respx` |

## Architecture: hexagonal

```mermaid
flowchart TB
    subgraph Infrastructure
        CTRL[Controllers<br/>FastAPI routers]
        REPO[(Repositories and clients<br/>PostgreSQL, Redis, NASA,<br/>moderation, FCM)]
    end
    subgraph Application
        SVC["Services<br/>(use cases)"]
    end
    subgraph Domain
        ENT[Entities and rules<br/>streaks, achievements,<br/>zone scoring, moderation]
        PORTS{{Ports}}
    end
    CTRL --> SVC
    SVC --> ENT
    SVC --> PORTS
    REPO -.implements.-> PORTS
```

- `domain`: business logic with no dependency on frameworks, DB or external services (the only external library allowed is Pydantic). It holds the entities, value objects, domain errors and the **ports** (`Protocol`) describing what the business needs from the outside ([ADR-0016](../obsidian_vault/decisions/0016-ports-i-entitats-riques-al-domini.md)).
- `application`: **services** (use cases) that orchestrate entities through ports. No business rules of their own and no FastAPI, SQLModel, Redis or httpx.
- `infrastructure`: everything that touches the outside world: **controllers** (FastAPI routers), **repositories** and external clients that implement the ports, and the composition root (`dependencies.py`, `@lru_cache` + `Depends`, [ADR-0017](../obsidian_vault/decisions/0017-injeccio-de-dependencies-i-services-singleton.md)).

**Dependency rule:** `domain` imports only the standard library, Pydantic and `app.domain`; `application` only those plus `app.application`; `infrastructure` may import any layer. It is enforced by `tests/architecture/test_layer_dependencies.py`.

Pattern for external data (e.g. APOD): the first request calls the external API and stores the result in Redis (and PostgreSQL where needed); later requests are served from cache. If the external API is down, cached data is returned instead of a 500.

## Structure

```text
backend/
├── app/
│   ├── main.py            # FastAPI app factory and lifespan
│   ├── domain/            # entities, value objects, ports
│   │   ├── shared/        # DomainError hierarchy
│   │   └── health/        # models and ports
│   ├── application/       # services
│   │   ├── shared/        # ApplicationError hierarchy
│   │   └── health/        # use case
│   └── infrastructure/    # routers, persistence, redis, clients
│       ├── api/           # error handlers (RFC 9457) and correlation id
│       ├── health/        # adapters, router and wiring
│       └── persistence/   # database settings, async sessions and metadata
├── tests/
│   ├── unit/              # domain, application and persistence tests
│   ├── integration/       # API and PostgreSQL integration tests
│   ├── architecture/      # layer dependency rules
│   ├── fakes/             # in-memory ports for the tests
│   ├── fixtures/          # recorded NASA/weather responses, geo data
│   ├── factories/         # users, events, messages, achievements
│   └── moderation_dataset/# text moderation evaluation set (ca/es/en)
├── .env.example
├── pyproject.toml
└── uv.lock
```

### Database migrations

Alembic migrations are managed from the `backend/` directory. The container entrypoint runs `alembic upgrade head` before starting the API and stops if the migration fails.

Review every autogenerated migration before committing it. Verify that it contains only the intended schema changes.

```bash
# Create a migration after changing SQLModel metadata
uv run alembic revision --autogenerate -m "describe_change"

# Apply all pending migrations
uv run alembic upgrade head

# Roll back all migrations
uv run alembic downgrade base

# Check migration heads
uv run alembic heads

```

### Adding a feature

The `health` module is the reference example. For a new module `<name>`:

1. **Domain** (`app/domain/<name>/`): entities/value objects in `models.py` and the ports in `ports.py` (e.g. `HealthReport` and the `HealthCheck` protocol).
2. **Application** (`app/application/<name>/`): the service that uses the ports (`HealthService`), with no FastAPI.
3. **Infrastructure** (`app/infrastructure/<name>/`): the adapters implementing the ports (`checks.py`), the provider `get_<name>_service` with `@lru_cache` and `<Name>ServiceDep` (`dependencies.py`); if the service needs a resource created in the lifespan (engine, Redis, HTTP client), the provider takes an `HTTPConnection` and reads it from `app.state` instead, as `health` and `auth` do (ADR-0017), and the router with its response model (`router.py`).
4. Register the router in `create_app()` (`app/main.py`).
5. **Tests** first (strict TDD, red `test:` commit before `feat:`): unit tests with fakes (`tests/fakes/`), API integration tests with `dependency_overrides`; the architecture test keeps checking the layers.

## Errors

Single error contract ([ADR-0018](../obsidian_vault/decisions/0018-errors-rfc-9457-amb-codis-estables.md)). Business and application code raises typed errors with a stable `code` (`SCREAMING_SNAKE`, e.g. `EVENT_NOT_FOUND`); only `infrastructure` knows HTTP, so there is no `HTTPException` outside it.

| Error | Layer | Status |
|---|---|---|
| `NotFoundError` | `domain/shared/errors.py` | 404 |
| `ConflictError` | `domain/shared/errors.py` | 409 |
| `ValidationError`, `BusinessRuleViolation` | `domain/shared/errors.py` | 422 |
| `UnauthorizedError` | `application/shared/errors.py` | 401 |
| `ForbiddenError` | `application/shared/errors.py` | 403 |
| `ExternalServiceError` (external provider down, no cache) | `application/shared/errors.py` | 503 |
| Other `DomainError` / `ApplicationError` | | 400 |

```python
raise NotFoundError("EVENT_NOT_FOUND", "Event 42 does not exist")
raise UnauthorizedError("INVALID_SESSION")  # message defaults to the code
```

`DomainError(code, message=None)` and `ApplicationError(code, message=None)` share the signature; `message` is technical (logs and `detail`), never shown to end users: the frontend translates by `code`. The status is resolved in `infrastructure/api/error_handlers.py` (`STATUS_BY_ERROR`, walking the class MRO), so a new subclass inherits its parent's status.

Every error is answered as `application/problem+json` (RFC 9457):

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

- `title` is the standard HTTP phrase; `type` is always `about:blank`.
- Request validation errors: 422, `code` `VALIDATION_ERROR` and `errors[]` with one `{field, message, type}` per field (Pydantic union branches such as `x.int` are trimmed to `x`). 5xx errors are logged at `warning`.
- Unknown routes and other HTTP errors keep their status with `NOT_FOUND`, `METHOD_NOT_ALLOWED` or `HTTP_<status>`.
- Unexpected exceptions: 500 `INTERNAL_ERROR` with a generic `detail`; no trace or class name leaves the server (it goes to the log with the `correlation_id`).
- **Correlation id:** the `X-Correlation-ID` header is added to every response. An incoming value is reused only if it matches `[A-Za-z0-9._-]{1,128}`; otherwise a `uuid4` is generated. The same id is in the body as `correlation_id`.

Adding a code: raise the existing class with the new `code` from `domain`/`application`, register it in the [error code catalogue](../.agents/skills/gestio-errors/references/cataleg-codis.md) and add its ca/es/en texts in the frontend. Never rename a published `code`.

## Scheduler

APScheduler (`AsyncIOScheduler`) runs inside the API process: it starts in the FastAPI lifespan and is stopped on shutdown. There is no job store: jobs are registered at startup.

| Variable | Default | Meaning |
|---|---|---|
| `SCHEDULER_ENABLED` | `true` | `false` neither starts the scheduler nor reports it in `/api/health` |
| `SCHEDULER_TIMEZONE` | `UTC` | IANA time zone of the scheduler |
| `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` | `300` | seconds between runs of the event reminders job (> 0) |
| `STORIES_PURGE_INTERVAL_SECONDS` | `900` | seconds between runs of the purge of the expired 24-hour stories (> 0) |

**Registering a job** (the only place): add a line to `register_jobs` in `app/infrastructure/scheduler/jobs.py`, using the `JobScheduler` port (`app/domain/scheduler/ports.py`):

```python
def register_jobs(scheduler: JobScheduler) -> None:
    scheduler.add_interval_job("purge-expired-posts", purge_service.run, seconds=3600)
```

- The job is an `async def` without arguments (build its service with the same providers as the API, [ADR-0017](../obsidian_vault/decisions/0017-injeccio-de-dependencies-i-services-singleton.md)); it runs on the event loop, so it must not block.
- Each job runs with `max_instances=1` and `coalesce=True`: a slow job never overlaps itself and missed runs are merged.
- An exception is logged (JSON, `job` field with the name) and does not stop the scheduler or the API.
- `/api/health` reports the `scheduler` component while it is enabled.
- A single API process is assumed; with several replicas a distributed lock would be needed.

Logs (including uvicorn's) are written to stderr as one JSON object per line, with `correlation_id` when there is one (`app/infrastructure/logging.py`). An unknown `SCHEDULER_TIMEZONE` fails at startup with a configuration error.

## Service contracts (Spotwise, group 21B)

- **Provided:** `GET /api/events/active` and `GET /api/events/upcoming` return relevant astronomical events (title, short description, category such as `lunar`, `solar`, `meteor_shower`).
- **Consumed:** Spotwise's space search (libraries and cafés in Barcelona) to suggest meeting points for events.

## Run and test

Prerequisite: [`uv`](https://docs.astral.sh/uv/). The Python version (3.14.9) is pinned by `.python-version` and `uv` installs it if needed.

```bash
cd backend                    # from the repository root
uv sync                       # install dependencies (virtual env in .venv)
uv lock --check               # verify uv.lock is up to date with pyproject.toml
uv run ruff check .           # lint
uv run ruff format --check .   # check formatting without modifying files
uv run mypy .                 # strict type checking
uv run lint-imports           # architecture contracts (import-linter)
uv run bandit -c pyproject.toml -r app -ll --ignore-nosec  # code security (fails on medium or high severity)
uv export --frozen --no-dev --no-emit-project -o /tmp/requirements.txt  # production dependencies (with hashes and ==, which --require-hashes checks)
uv run pip-audit -r /tmp/requirements.txt -s osv --require-hashes --disable-pip  # known vulnerabilities (OSV)
uv run pytest                 # tests (with coverage)
uv run pytest -n auto         # same, in parallel (one database and Redis index per worker)
uv run pytest -p randomly --randomly-seed=<seed>  # reproduce an order-dependent failure (seed on the first output line)
uv run pytest -m quarantine   # only the quarantined tests (@pytest.mark.quarantine(reason="TG-NNN ..."))
uv run uvicorn app.main:app --reload  # start the API (http://127.0.0.1:8000/api/docs)
```

- Dependencies are managed with `uv add` / `uv add --dev`; `uv.lock` is committed to keep installations reproducible. `pip` is not used.
- All configuration (ruff, mypy, pytest, coverage) lives in `pyproject.toml`.

The full stack (API, PostgreSQL/PostGIS, Redis, moderation) is started with Docker Compose from [`../infra`](../infra/README.md). Copy `.env.example` to `.env`; real secrets are never committed.

## Continuous integration

The [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) workflow runs the `backend` job on every pull request to `develop` or `main` and on every push to `develop` or `main`. In a PR it only runs if `backend/**` or the workflow itself changed; otherwise the job shows as *skipped* and does not block the PR. A new push to the same PR cancels the previous run.

Exact commands (from `backend/`, the same ones as the workflow):

```bash
cd backend                                 # from the repository root
uv sync --locked                           # fails if uv.lock is out of date
uv run ruff check .                        # lint
uv run ruff format --check .               # formatting
uv run mypy .                              # strict type checking
uv run lint-imports                        # architecture contracts (import-linter)
uv run pytest --cov-report=xml:coverage.xml  # tests + coverage report
```

- **Coverage:** the report is published as the `backend-coverage` artifact (`coverage.xml`). To download it: GitHub → **Actions** tab → the run → **Artifacts** section at the bottom of the summary page.
- **Services:** PostgreSQL (PostGIS 18) and Redis 8 start by themselves as service containers in the CI. No Docker Compose or `.env` is needed.
## PostgreSQL

The asynchronous PostgreSQL connection is configured through environment variables:

- `POSTGRES_DB`: database name.
- `POSTGRES_USER`: database user.
- `POSTGRES_PASSWORD`: database password.
- `POSTGRES_HOST`: database host.
- `POSTGRES_PORT`: database port.

See `.env.example` for example values. Do not commit real credentials.

To run a local PostgreSQL:

```bash
docker run --name perseida-postgres   -e POSTGRES_DB=perseida   -e POSTGRES_USER=postgres   -e POSTGRES_PASSWORD=change_me   -p 5432:5432   -d postgres:18
```

This starts PostgreSQL only (no PostGIS); use a PostGIS-enabled image for geospatial work. Then copy `.env.example` to `.env` with the same values and `POSTGRES_HOST=localhost`.

Database settings are validated during application startup. The asynchronous engine and session factory are created in FastAPI's lifespan and the engine is disposed when the application shuts down. A session is provided per request; successful requests commit, while exceptions trigger a rollback.

`persistence/models.py` sets the SQLModel naming convention (imported by `app.main`). The `ck` convention uses `%(constraint_name)s`, so every `CheckConstraint` must have an explicit `name`, otherwise Alembic migrations (TG-41) will fail.

The engine uses lazy connections: creating it does not immediately establish a connection to PostgreSQL. The first database operation opens the connection.

## Redis

Redis is only a TTL cache and the pub/sub bus for the WebSocket chat; nothing that must survive lives here (PostgreSQL is the source of truth). The asynchronous client is created in FastAPI's lifespan and closed on shutdown. Configuration (see `.env.example`):

- `REDIS_HOST`, `REDIS_PORT`: server address (`redis://host:port/db`).
- `REDIS_DB` (optional, 0..15, default 0): logical database. The tests use 15 and, under pytest-xdist, one per worker (15, 14...).
- `CACHE_DEFAULT_TTL_SECONDS`: default TTL in seconds (3600 if unset).
- `REDIS_SOCKET_TIMEOUT_SECONDS`: connect and socket timeout in seconds (2 if unset), so a hung Redis behaves as a cache miss.

To run a local Redis: `docker run -d --name perseida-redis -p 6379:6379 redis:8`, then set `REDIS_HOST=localhost`.

**Ports** (`app/domain/shared/ports.py`): `Cache` (`get`, `set` with an optional per-key `ttl_seconds`) and `PubSub` (`publish`, `subscribe`). Redis adapters live in `app/infrastructure/cache/`; inject them with `CacheDep` and `PubSubDep` (they also work in WebSocket endpoints).

**Lazy cache:** `get_or_load(cache, key, load, adapter, ttl_seconds=None)` (`app/application/shared/cache.py`) returns the cached value or calls `load`, stores the result and returns it. If Redis is down, `RedisCache` logs a warning and behaves as a miss, so the data still comes from the source (no HTTP 500).

**Key convention:** callers use `<domain>:<id>` and the adapter stores it as `cache:<domain>:<id>`, e.g. `cache:apod:2026-10-05`. Each feature chooses its own TTL.

**Chat keys:** `ratelimit:chat:<user_id>` and `chat:republished:<author_id>:<client_message_id>`, and channel `room:chat:event:<event_id>` (see [Event chat](#event-chat)).

**Pub/sub:** `async with pubsub.subscribe(channel) as messages:` yields the messages published after entering the block; every subscriber of the channel receives each message and other channels do not. A Redis failure raises `ExternalServiceError` (`PUBSUB_UNAVAILABLE`, HTTP 503).

Integration tests (`tests/integration/test_redis.py`) run when `REDIS_HOST` is set; the CI provides Redis 8.

## APOD (NASA)

`GET /api/apod` returns NASA's Astronomy Picture of the Day; `GET /api/apod?date=YYYY-MM-DD` returns the one of that date. The adapter (`app/infrastructure/apod/nasa_provider.py`) looks for it in this order:

1. **Redis** (`cache:apod:<date>`, TTL 24 h).
2. **PostgreSQL** (`apod` table, one row per date): every APOD received from NASA is stored, and a hit refills Redis.
3. **NASA**: the answer is stored in PostgreSQL and Redis. NASA's own API (`https://api.nasa.gov/planetary/apod`) no longer returns the real APOD (see below), so the adapter reads first the **RSS feed** `https://science.nasa.gov/feed/apod-basic/` (undocumented; it only keeps the latest **30 days**, ignores any date filter, and has no videos here) and, if that fails, the JSON API as a fallback (e.g. dates older than 30 days).

Without a date, today (UTC) is looked up in Redis and PostgreSQL; if it is not there, NASA is asked for its latest published APOD. If NASA fails (error, timeout or an unusable answer), the stored data is returned: the APOD of that date or, for today, the latest stored one. With nothing stored the answer is 503 `APOD_UNAVAILABLE`. If Redis is down the request still works through PostgreSQL and NASA.

So that NASA is not called on every request, two answers are kept in Redis for **15 minutes** (`RETRY_AFTER_SECONDS`): today's result while NASA has not published it yet (`cache:apod:today:<date>`), and a failed NASA call (`cache:apod:unavailable:<date|latest>`), which is not repeated until it expires.

Configuration (`.env`):

| Variable | Default | Meaning |
|---|---|---|
| `NASA_API_KEY` | (required) | Key from [api.nasa.gov](https://api.nasa.gov). Locally `DEMO_KEY` works (rate-limited). It is sent in the `X-Api-Key` header, never in the URL, so it does not show up in the logs. |
| `NASA_CONNECT_TIMEOUT_SECONDS` | `3` | Connection timeout |
| `NASA_TIMEOUT_SECONDS` | `10` | Total timeout of a request (no retries) |
| `NASA_APOD_FEED_URL` | `https://science.nasa.gov/feed/apod-basic/` | APOD RSS feed (tried first). Optional, https only. |
| `NASA_APOD_API_URL` | `https://api.nasa.gov/planetary/apod` | NASA JSON API (fallback). Optional, https only. `NASA_API_KEY` is sent to this URL: point it only at a host you trust. |

The API does not start without `NASA_API_KEY`. In production it comes from the `NASA_API_KEY` GitHub secret; never commit a real key.

> NASA's API currently answers with a placeholder instead of the APOD (the NASA Science logo and a generic text, seen on 2026-10-21; APOD moved to science.nasa.gov). That is why the RSS feed goes first. The client still rejects the placeholder (also in the feed), so it is never stored.
>
> Feed limits: only images (`.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`) are kept; a video entry is discarded (`APOD_UNAVAILABLE` if the API cannot answer either). The date of an entry is the UTC day of its publication, and the text of `explanation` and `copyright` is converted from HTML to plain text. The failure of a call is cached 15 minutes only when the feed **and** the API fail.

## Event details (TG-55)

`GET /api/events/{event_id}/details?lang=&lat=&lon=` (public) returns the technical data and a curated physical explanation of an event ([ADR-0043](../obsidian_vault/decisions/0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura.md)). `EventResponse` and the Spotwise contract do not change: the sheet is a separate response, a union discriminated by `category` (`launch`, `lunar`, `meteor_shower`, `solar`) in which every field is always present and may be `null`. `lang` is `ca`, `es` or `en` (default `en`); `lat` and `lon` (both or none, else 422) only matter for solar eclipses. 404 `EVENT_NOT_FOUND`.

- **A source that fails never fails the sheet:** a Moon outside the ephemeris, USNO down or an out-of-range value come out as `null` with a warning and the answer is 200. Technical data of another category than the event is our bug: 500 `INTERNAL_ERROR`.
- **Where the data comes from:** launches (rocket, provider, status, mission, orbit, pad) from the same Launch Library 2 call as the event; Moon figures computed on read with Skyfield and the bundled ephemeris (offline; outside 2026-2030 there are no lunar fields); meteor showers from the stored `technical_data` of the event; solar eclipse type from the USNO title and its local view from USNO.
- **Local view of an eclipse:** `GET https://aa.usno.navy.mil/api/eclipses/solar/date` (no key) for the place rounded to 1 decimal (about 11 km), cached in Redis for 7 days under `eclipse:local:<date>:<lat>:<lon>`, one call per key at a time, and a 60 s failure marker. If USNO fails, the sheet has no local data. The duration is that of the eclipse visible at the place, not of totality. Obscuration is a 0-1 fraction and the duration is in seconds.
- **Maintaining the data:** `app/infrastructure/events/data/meteor_showers.json` holds the nine main showers per year copied from Table 5 of the [IMO calendar](https://www.imo.net/files/meteor-shower/cal2026.pdf) (radiant RA/Dec in degrees, velocity, population index). To add a year, copy its Table 5 (the radiant constellation was derived once from RA/Dec with Skyfield; the Perseids are stored as `Per` by decision). `app/infrastructure/events/data/event_explanations.json` has the explanations in ca/es/en as plain text (never generated at run time); a missing key falls back to its parent (`solar.x` to `solar`), and the file is validated at startup.
- **Privacy and limits:** the user's `lat`/`lon` never reach the logs (the uvicorn access line of `/api/events` is logged without its query string, application warnings omit the place, and NPM disables access and error logs for event routes). Event endpoints keep the general shared ingress limit of 600 requests per minute with a burst of 100. USNO has a provisional backend process-wide outbound ceiling of 30 calls per minute with a burst of 5, shared across callers and not derived from IP or coordinates; no numeric USNO quota is publicly documented, and cache hits do not consume a token (see `infra/README.md`).
- **No new environment variables.** The migration `73b992c432d4` adds the nullable `astronomical_events.technical_data` JSONB column.

## Meeting points (Spotwise)

`GET /api/meeting-points?profile=watch_party|study&lat=…&lon=…` recommends Spotwise spaces (libraries and cafés) near the user (TG-352). Contract: `obsidian_vault/arquitectura/contracte-spotwise.md`. Needs a session (401 `INVALID_SESSION`, 403 for a suspended or deleted account).

- The location is rounded to 3 decimals (about 100 m). Spotwise is asked with the profile (`watch_party`: `grup=true`; `study`: `silenci=silencios`, `endolls=molts`, `endolls=pocs`), and Perseida keeps the spaces at most 1,500 m away that confirm the profile: group-friendly with wifi for `watch_party`, silent for `study` (plugs are only a preference). Unvoted values (`null`) do not count as confirmed; Spotwise's order is kept.
- The result is cached in Redis for **5 minutes** per profile and rounded location (`cache:meeting_points:<profile>:<lat>:<lon>`).
- If Spotwise fails (timeout, connection, 4xx/5xx or a body that is not a JSON list) the answer is 503 `MEETING_POINTS_UNAVAILABLE`, never a 500, and nothing is cached. An invalid space is dropped and logged.
- At most 60 calls per minute reach Spotwise (sliding window, per process: one client built in the lifespan, ADR-0003); beyond that the answer is 503 `MEETING_POINTS_UNAVAILABLE` without calling it.
- Without `SPOTWISE_API_TOKEN` the example answer of the Spotwise document is served (mock, `app/infrastructure/meeting_points/spotwise_examples.json`), so local runs and CI never call Spotwise.

| Variable | Default | Meaning |
|---|---|---|
| `SPOTWISE_API_TOKEN` | (empty: mock) | Token Spotwise hands out privately. Sent in the `Authorization: Token …` header, never in the URL or the logs. In production it comes from the `SPOTWISE_API_TOKEN` GitHub secret; never commit it. |
| `SPOTWISE_URL` | `http://nattech.fib.upc.edu:40420` | Spotwise base URL (Spotwise serves HTTP only) |
| `SPOTWISE_TIMEOUT_SECONDS` | `5` | Timeout of each request (recommended by Spotwise) |

## Moderation worker and client (TG-81, TG-101)

The API starts one moderation worker (`app/application/moderation/worker.py`) as a task of its `lifespan`. It takes the `moderation_queue` one item at a time, in arrival order, and applies the verdict of the internal `moderation` service (client in `app/infrastructure/moderation`). With `MODERATION_ENABLED=false` (default, and production until the human review queue exists) it approves queued content without calling the service. When enabled it is fail-closed: nothing is approved without a verdict. Logs carry no content. Contract and behaviour: `obsidian_vault/arquitectura/components/moderation.md` and `obsidian_vault/arquitectura/model-de-domini.md`.

| Variable | Default | Meaning |
|---|---|---|
| `MODERATION_URL` | `http://moderation:8000` | `http` or `https` base URL. Invalid port or host, port 0, query, fragment, credentials or a leading space are rejected when the settings are loaded |
| `MODERATION_TIMEOUT_SECONDS` | `10` | Total deadline of a request, without the wait for its turn. Positive and finite; the value is not validated yet |
| `MODERATION_ENABLED` | `false` | `true` evaluates queued content with the `moderation` service; `false` approves it without calling the service |

## Text moderation evaluation (TG-101)

`scripts/evaluate_moderation.py` sends the sentences of `tests/moderation_dataset/text.jsonl` to the `moderation` service one at a time and prints a Markdown report of detections and false positives by language and group. Run it by hand, never in CI, with the service up.

To expose the service locally:

```bash
docker run -d --name perseida-moderation-eval --cpus 1 --memory 2300m --memory-swap 2300m -p 127.0.0.1:8000:8000 perseida-moderation:latest
```

Wait until `http://127.0.0.1:8000/health` returns 200 before running the script.

```bash
cd backend                    # from the repository root
uv run python -m scripts.evaluate_moderation   # options: --dataset PATH, --url URL
```

Remove the container afterwards:

```bash
docker rm -f perseida-moderation-eval
```

- The default URL is `http://127.0.0.1:8000`. Docker Compose publishes no port for `moderation`, so start a separate container from the image built locally (`perseida-moderation:latest`). Port 8000 must be free (the API uses it by default).
- Each request uses `MODERATION_TIMEOUT_SECONDS`.
- There is no pass threshold and the returned category is not scored. Requests without a verdict are counted apart and make the exit code 1.
- Current figures and their limits: `obsidian_vault/arquitectura/components/moderation.md`.

## Push notifications (FCM, TG-73)

The API sends push notifications to Android devices through Firebase Cloud Messaging with `firebase-admin` 7.7.0 (decision: `obsidian_vault/decisions/0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens.md`; provider: `obsidian_vault/arquitectura/serveis-externs.md`). The app registers the FCM token of each device; the direct chat is the first consumer (when the recipient has no open WebSocket).

| Endpoint | What it does |
|---|---|
| `POST /api/devices` | Body `{token, platform}` (`android` or `ios`). Registers or renews the device token of the session user; answers 200 `{id, platform}`. Idempotent: if the token belonged to another user it moves to this one |
| `POST /api/devices/unregister` | Body `{token}`. Removes the token; 204 always (an unknown token, or another user's, also answers 204) |
| `POST /api/auth/logout` | Optional body `{device_token}`: besides closing the session it unregisters that device. Always 204: a `device_token` that is not text is ignored, and if the unregistration fails the device is not removed (it goes by `google_sub`, so a suspended or deleted account is unregistered too) but the logout still answers 204 |
| `POST /api/admin/devices/push-test` | Body `{user_id, title, body}`. Sends a test push to all the user's devices. Admin role only: 200 `{sent}`, 403 `INSUFFICIENT_ROLE`, 503 `PUSH_UNAVAILABLE` if FCM does not answer |

All of them need a session (401 `INVALID_SESSION`) and validate the body (422 `VALIDATION_ERROR`).

- A token that FCM reports as dead (`UNREGISTERED` or `INVALID_ARGUMENT`) is purged; any other per-token error (quota, server, credentials) keeps it. Calls are sent in chunks of 500, with a timeout and no retries (best effort).
- A direct-chat push has the sender's display name as title (`Perseida` if unknown), the text cut to 100 characters as body, and `conversation_id` as data.
- Without `FCM_CREDENTIALS_JSON`, or with an invalid JSON, the API starts anyway with a sender that sends nothing and logs one warning.
- Logs never carry a whole token (only the last 6 characters) or the credentials.
- Not covered (out of scope): a limit of devices per user, rate limiting, iOS (APNs).

| Variable | Default | Meaning |
|---|---|---|
| `FCM_CREDENTIALS_JSON` | (empty: push disabled) | Firebase service account JSON **on a single line**. Secret: never commit it. In production it comes from the `FCM_CREDENTIALS_JSON` GitHub secret |
| `FCM_TIMEOUT_SECONDS` | `10` | Timeout of each call to FCM |

## Event reminders (TG-75)

The `event-notifications` job (registered in `register_jobs`, `app/infrastructure/scheduler/jobs.py`) runs `EventNotificationService.run()` every `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` seconds (`300` by default, must be > 0) and sends a push to the people who want to know about each event of the next 7 days, once per lead time (1 h, 1 d or 7 d) and in their language. It never raises: an error in one event or user is logged and the rest go on. Decision and rules: `obsidian_vault/decisions/0040-recordatoris-d-esdeveniments-amb-el-planificador.md`.

- **Who:** active users with at least one registered device who are subscribed to the event, whose saved preference matches it (category and radius) or who never saved one (defaults: all categories, 1 day). A saved preference with no categories (notifications off) never gets the reminder, even if subscribed.
- **Once:** every reminder is claimed in `event_notification_deliveries` (`UNIQUE (user_id, event_id, lead_time)`) before it is sent; a failed send, or one that reaches no device, is marked `failed` and not retried.
- **Events:** the job reads them with `EventService.upcoming(7)`, with the same Redis cache and TTL as the API (it does not call the sources more often).
- **Test endpoint:** `POST /api/admin/events/{event_id}/push-test` (admin role) sends the reminder to the calling admin's devices only, in their language and with the lead time that is due now (or 1 day), and records nothing. Answers 200 `{sent}`, 404 `EVENT_NOT_FOUND`, 403 `INSUFFICIENT_ROLE`, 503 `PUSH_UNAVAILABLE`.

The `stories-purge` job runs `StoryService.purge_expired()` every `STORIES_PURGE_INTERVAL_SECONDS` seconds (`900` by default, must be > 0): it deletes the expired 24-hour stories, whatever their status, and their image; if an image cannot be removed, the story is kept and the next run retries it (TG-68).

## Daily quiz

One astrophysics question per UTC day, the same for everyone, in Catalan, Spanish or English (TG-60). Contract: `obsidian_vault/arquitectura/contracte-quiz.md`.

| Endpoint | What it does |
|---|---|
| `GET /api/quiz/today?lang=ca\|es\|en` | Today's question, without its solution. Without `lang`, the user's preferred language. If the user already answered, `result` holds their result |
| `POST /api/quiz/today/answer` | Stores the answer (`date`, `question_id`, `chosen_option` 0-3) and returns whether it is right, the right option, the explanation and the source. 201; 409 `QUIZ_ALREADY_ANSWERED` or `QUIZ_EXPIRED`; 422 `QUIZ_QUESTION_MISMATCH` |

Both need a session (401 `INVALID_SESSION`).

- **Bank:** 100 questions in `alembic/seed/quiz_questions.json`, each with a fixed UUIDv7 `id`, 4 options, the right one, an explanation and an https source, in the three languages. The migration `a6e1d58c0b92` loads them into `quiz_questions` and `quiz_question_translations`; `tests/unit/infrastructure/quiz/test_quiz_seed.py` validates the file. Downgrading the seed keeps the questions that answers or days point to, so no answer is lost; upgrading again restores the rest with the same ids.
- **Question of the day:** the first request of a day stores its question in `quiz_days`, and that day keeps it. It is the first question never given (in `position` order) or, once all have been given, the one given longest ago (`next_question` in `app/domain/quiz/rules.py`). So no question repeats within as many days as the bank has questions, and when the bank grows the new questions come before any repeat.
- **Cache:** `cache:quiz:daily:<date>:<lang>` in Redis until midnight UTC. If the cache cannot be read, the question is read from PostgreSQL. With Redis down the session cannot be checked either, so the endpoints answer 503 `SESSION_UNAVAILABLE` (ADR-0008).
- **Answers:** `quiz_answers`, one per user and day (unique constraint `uq_quiz_answers_user_id`, also with two requests at once).
- **Adding questions:** append them at the end of the JSON file **and** add a new data migration that inserts them after the last position. Editing the file alone does not change a database that is already migrated, and reordering it changes the calendar.

## Authentication

The app signs the user in with Google (OAuth2 + PKCE) and sends the Google `id_token` to the backend, which never receives the authorization code and never stores a password ([ADR-0008](../obsidian_vault/decisions/0008-google-oauth2-pkce-jwks-i-sessio-propia.md)). The backend checks the token and issues its own session.

**Flow:**

1. `POST /api/auth/google` with `{"id_token": "<Google token>", "language": "ca"}` (`language` is optional).
2. `GoogleJwksVerifier` checks the RS256 signature with Google's public keys (JWKS, cached for 1 hour; an unknown `kid` triggers one new download, at most once a minute), the issuer, the audience (one of the clients in `GOOGLE_CLIENT_IDS`), the expiration and that the email is verified. Otherwise: 401 `INVALID_GOOGLE_TOKEN`. If Google does not answer and no keys are cached: 503 `IDENTITY_PROVIDER_UNAVAILABLE`.
3. The `AccountGateway` port signs the account up on the first access and returns its status: suspended or banned → 403 `ACCOUNT_SUSPENDED`; deleted → 403 `ACCOUNT_DELETED`.
4. The backend issues two JWTs signed with HS256 and `JWT_SECRET`: an access token (15 minutes) and a refresh token (30 days), with the claims `sub` (the `google_sub`), `jti` (unique per token), `sid` (session id, shared by the access and the refresh token of a pair and kept by `refresh`), `type` (`access` or `refresh`), `iat` and `exp`. Each one is registered in Redis as `session:<type>:<jti>` with a TTL equal to its lifetime, and listed in the user index `user_sessions:<sub>` (members `<sid>:<type>:<jti>`).
5. Response `200`: `{"access_token", "refresh_token", "token_type": "bearer", "expires_in"}` (`expires_in` in seconds).

A token is valid only if its signature and expiration are correct **and** its Redis key exists. Deleting the key revokes the token at once; if Redis restarts, the sessions are lost and users sign in with Google again. If Redis is down, the endpoints answer 503 `SESSION_UNAVAILABLE`.

**Refresh:** `POST /api/auth/refresh` with `{"refresh_token": "..."}` returns a new pair and deletes the old refresh token from Redis; using it again returns 401 `INVALID_SESSION`.

**Configuration** (`.env.example`; `AuthSettings` in `app/infrastructure/auth/config.py`):

| Variable | Meaning |
|---|---|
| `GOOGLE_CLIENT_IDS` | Accepted audiences (`aud`) of the Google token: the OAuth clients of the app (web, Android, iOS), comma-separated |
| `JWT_SECRET` | HS256 key, at least 32 characters; never commit a real one |
| `ACCESS_TOKEN_MINUTES` | Access token lifetime (15 by default) |
| `REFRESH_TOKEN_DAYS` | Refresh token lifetime (30 by default) |

**Protecting an endpoint:** add `CurrentSessionDep`. It reads `Authorization: Bearer <access token>` and returns the `SessionClaims`. Without a header, with an invalid or revoked token, or with a refresh token it answers 401 `INVALID_SESSION`.

```python
from app.infrastructure.auth.dependencies import CurrentSessionDep


@router.get("/me")
async def me(session: CurrentSessionDep) -> MeResponse:
    return MeResponse(google_sub=session.sub)  # sub is the user's google_sub
```

**Users and sign-up (US #45).** The `AccountGateway` port is implemented by `UserAccountGateway` (`app/infrastructure/users/`), which delegates to `UserService.sign_in` (`app/application/users/`):

- **First access:** a `google_sub` that does not exist creates the user (role `user`, name and avatar from the Google profile). The optional `language` of the login body (`ca`, `es` or `en`; anything else or absent means `ca`) is stored only then. The insert is `INSERT … ON CONFLICT DO NOTHING`, so two simultaneous first accesses leave a single user.
- **Returning access:** no new user; `last_login_at` is updated.
- **Email of another account:** if the email already belongs to a user linked to a different `google_sub`, 409 `EMAIL_ALREADY_REGISTERED` (identities are never linked automatically).
- **Deleted, suspended or banned:** 403 and nothing is created or updated; the `google_sub` of a deleted account stays reserved.

**Current user:** `GET /api/users/me` returns `id`, `email`, `display_name`, `avatar_url`, `preferred_language` and `role` of the session owner. 401 `INVALID_SESSION` without a valid session; 403 `ACCOUNT_SUSPENDED` or `ACCOUNT_DELETED` if the account cannot be used.

**Logout:** `POST /api/auth/logout` (header `Authorization: Bearer <token>`) revokes the whole session, the access and the refresh token, through their shared `sid` (`SessionStore.revoke_session`) and answers 204. It is idempotent: an expired, invalid or already revoked token, or no token at all, also answers 204. Suspending or banning (#78, #102) uses `SessionStore.revoke_all(sub)`; the refresh then fails with 401 because its key no longer exists.

For tests use `FakeAccountGateway` (`tests/fakes/auth.py`); `tests/integration/test_auth_api.py` shows the full flow with Google simulated by `respx`.

The error codes (`INVALID_GOOGLE_TOKEN`, `INVALID_SESSION`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`, `IDENTITY_PROVIDER_UNAVAILABLE`, `SESSION_UNAVAILABLE`, `EMAIL_ALREADY_REGISTERED`) are in `app/application/auth/errors.py` and in the error catalog. The three that `users` also raises (`INVALID_SESSION`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`) are defined in `app/application/shared/error_codes.py` and `AccountStatus` in `app/domain/shared/account.py`, so `auth` and `users` never import each other in `domain` or `application` (`tests/architecture`); `main.py` composes them by handing `UserAccountGateway` to `build_auth_service`.

## WebSocket (real time)

`/api/ws` (`wss://` behind nginx-proxy-manager) is the real-time endpoint for chat and events, in the same FastAPI process and on top of Redis pub/sub ([ADR-0030](../obsidian_vault/decisions/0030-protocol-websocket-i-revocacio-per-pub-sub.md)). The event chat rooms are described in [Event chat](#event-chat); direct messages are described in [Direct chat](#direct-chat-tg-65).

**Handshake and auth.** The handshake takes no token or query parameter. The first frame must be `{"type":"auth","token":"<access token>"}`; if it is valid and not revoked, the server answers `{"type":"auth","payload":{}}`. Any other first frame, an invalid, expired, refresh or revoked token, or no frame within `WS_AUTH_TIMEOUT_SECONDS` closes with 4401. The token never appears in the URL or the logs. The endpoint calls `AuthService.authenticate` directly (`CurrentSessionDep` uses `HTTPBearer`, which does not work over WebSocket).

**Envelope.** Every frame, both ways, is JSON `{type, room?, payload, id}` (`app/domain/realtime/models.py`) with `type` one of `auth`, `subscribe`, `unsubscribe`, `message`, `error`, `ping`, `pong`. `room` matches `^[a-z0-9_-]+(:[a-z0-9_-]+)*$` (max 64) and travels on Redis channel `room:<room>`.

| Client sends | Server answers |
|---|---|
| `subscribe` (+`room`) / `unsubscribe` | Echo of the same `type`, `room` and `id` with `payload: {}`. Subscribing twice does not duplicate messages; unsubscribing from an unknown room is not an error. |
| `message` (+`room`, `payload`) | Echo as acknowledgement; the other subscribers of the room receive it, the sender does not. |
| `ping` | `pong` with the same `id`. |
| `pong` | Nothing (answer to the server's heartbeat `ping`). |

**Heartbeat.** Every `WS_HEARTBEAT_SECONDS` the server sends a `ping`; without a `pong` by the next tick it closes with 1001. At each tick it also checks that the access token still exists, so an expired or revoked session closes with 4401.

**Revocation.** `RedisSessionStore` publishes `{"sid": ...}` (`null` for `revoke_all`) to `session-revoked:<sub>` after revoking; the WebSocket subscribed to that channel closes with 4401 at once if the `sid` is its own or `null`. If the publish fails (Redis down) the token revocation stands, a warning is logged and the error is not raised; the socket closes at the next heartbeat tick.

**Errors.** A bad frame (not JSON, outside the envelope, unknown `type`, invalid `room`) gets an `error` frame and the connection stays open. Its `payload` is RFC 9457 (`type`, `title`, `status`, `detail`, `code`, `correlation_id`) with stable codes (`app/application/realtime/errors.py`), the catalog that #64 and #65 reuse: `VALIDATION_ERROR` (422), `UNKNOWN_FRAME_TYPE` (422), `NOT_SUBSCRIBED` (409, `message` to a room the client has not subscribed to), `PUBSUB_UNAVAILABLE` (503, Redis down on subscribe or publish), `INTERNAL_ERROR` (500), `FORBIDDEN` (403) and `RATE_LIMITED` (429). Close codes: 4401 not authenticated, revoked or expired; 1013 Redis fails mid-connection; 1011 internal error; 1003 binary frame; 1001 heartbeat without reply; 4429 too many simultaneous connections for the user.

| Variable | Meaning |
|---|---|
| `WS_AUTH_TIMEOUT_SECONDS` | Seconds to send the `auth` frame (10 by default) |
| `WS_HEARTBEAT_SECONDS` | Heartbeat interval in seconds (30 by default) |
| `WS_MAX_ROOMS` | Maximum rooms per connection (20 by default) |
| `WS_MAX_FRAME_BYTES` | Maximum size of an incoming frame in bytes (65536 by default) |
| `WS_SEND_TIMEOUT_SECONDS` | Maximum seconds to send a frame to a client (5 by default) |
| `WS_MAX_CONNECTIONS_PER_USER` | Maximum simultaneous connections per user (3 by default) |

Subscribing to a new room past `WS_MAX_ROOMS` is answered with the `RATE_LIMITED` error and the connection stays open. A frame larger than `WS_MAX_FRAME_BYTES` is answered with `VALIDATION_ERROR` (or closes with 4401 if it is the first frame) and is not processed. A binary frame closes with 1003. A client that does not read (a send exceeding `WS_SEND_TIMEOUT_SECONDS`) is closed with 1013. The connection of a user who already has `WS_MAX_CONNECTIONS_PER_USER` is closed with 4429 on authenticating, without sending anything; the user's other connections are untouched. The `correlation_id` of the errors is the one of the handshake request (`X-Correlation-ID`) and is also in the logs.

In the container, uvicorn enforces `WS_MAX_FRAME_BYTES` before the application receives a message and closes oversized messages with code 1009; the application-level errors described above apply when a server does not enforce that limit first.

`uvicorn` needs a WebSocket library (`websockets`, pinned in `pyproject.toml`); without one it answers the handshake with 404. `tests/integration/test_websocket_uvicorn.py` checks the 101 against a real server. Other tests: `tests/unit/application/test_realtime_session.py` (fakes), `tests/unit/infrastructure/realtime/` (TestClient) and `tests/integration/test_websocket_redis.py` (real Redis, two clients, revocation and Redis down through a cuttable TCP proxy).

## Event chat

Chat per astronomical event ([ADR-0033](../obsidian_vault/decisions/0033-xat-per-esdeveniment-sala-missatge-i-flux.md), component note [chat](../obsidian_vault/arquitectura/components/chat.md)): one room per event (0..1, created on demand), only for users subscribed to the event. Messages are stored in PostgreSQL and fanned out in real time over the WebSocket. Sending goes through the WebSocket; the REST API gives the rooms and the history. All endpoints need a session; without a subscription to the event they answer `403 FORBIDDEN`.

| Endpoint | What it does |
|---|---|
| `GET /api/chat/rooms` | Rooms of the events the user is subscribed to, each with its latest message (or `null`), newest first. The app builds its room list from this plus `GET /api/me/subscriptions` |
| `PUT /api/events/{event_id}/chat/room` | Opens the room of the event (creates it if needed); idempotent, always 200. 404 `EVENT_NOT_FOUND` |
| `GET /api/events/{event_id}/chat/messages` | History page, newest first. `limit` 1 to 50 (50 by default) and `before` (the opaque `next_cursor` of the previous page). 422 `CHAT_INVALID_LIMIT` or `CHAT_INVALID_CURSOR` |

Every message has `id`, `room_id`, `author {id, name}`, `text` (already cleaned by the server) and `sent_at`; `author.name` is the profile name (it may be `null`) and never the email.

**WebSocket room.** `chat:event:<event_id>` (the UUID in canonical form), on Redis channel `room:chat:event:<event_id>`. The client sends `subscribe` and then `message` with `payload {"text": "...", "client_message_id": "<UUID>"}`; the `client_message_id` (canonical UUID, generated once per message and reused in every retry) is required. The server answers with the ack `{id, sent_at}` of the stored message and sends the full message to the other subscribers of the room (the sender does not receive it again). Errors: `VALIDATION_ERROR`, `NOT_SUBSCRIBED`, `FORBIDDEN`, `RATE_LIMITED`, `CHAT_MESSAGE_EMPTY`, `CHAT_MESSAGE_TOO_LONG` (max 1000 characters once cleaned), `CHAT_IDEMPOTENCY_CONFLICT` (same key with another room or text) and `PUBSUB_UNAVAILABLE` (the message is stored but could not be published; retrying with the same key publishes it again). When the user unsubscribes from the event, the server sends an `unsubscribe` frame for the room.

**Flow of a message.** Event and subscription check, text cleaning, idempotency check, rate limit, moderation, storage, publication, ack; it stops at the first failure. The moderator is provisional (it approves everything) until #81.

| Variable | Meaning |
|---|---|
| `CHAT_RATE_LIMIT_MESSAGES` | Messages allowed per user and window (10 by default) |
| `CHAT_RATE_LIMIT_WINDOW_SECONDS` | Window in seconds (10 by default) |
| `CHAT_MESSAGE_MAX_LENGTH` | Maximum length of a message, 1 to 1000 (1000 by default) |
| `CHAT_IMAGE_RATE_LIMIT` | Chat photo uploads per user and window (10 by default, TG-949) |
| `CHAT_IMAGE_RATE_LIMIT_WINDOW_SECONDS` | Window in seconds (60 by default) |

**Redis keys and channels.** `ratelimit:chat:<user_id>` (fixed-window counter, TTL = the window), `chat:republished:<author_id>:<client_message_id>` (10 s, so a retry of a stored message is not fanned out again in a loop) and channel `room:chat:event:<event_id>`.

**Try it locally.**

```bash
cd infra && docker compose up -d db cache   # PostgreSQL and Redis (ports published by docker-compose.override.yml)
cd ../backend
cp .env.example .env                        # POSTGRES_HOST and REDIS_HOST are localhost; fill in the secrets
uv run alembic upgrade head                 # create the tables (event_chat_rooms, chat_messages, ...)
uv run uvicorn app.main:app --reload        # API at http://127.0.0.1:8000/api/docs, WebSocket at ws://127.0.0.1:8000/api/ws
```

Sign in (`POST /api/auth/google`), subscribe to an event (`PUT /api/events/{event_id}/subscription`), open the room (`PUT /api/events/{event_id}/chat/room`) and connect a WebSocket client to `/api/ws`: first frame `{"type":"auth","token":"<access token>"}`, then `{"type":"subscribe","room":"chat:event:<event_id>","payload":{},"id":"1"}` and a `message` frame in the same room with `payload {"text":"Hello","client_message_id":"<UUID>"}` and a new `id`.

## Direct chat (TG-65)

The direct chat has a persistent conversation for each ordered pair of users, without a follow requirement. Endpoints require a session and return errors as RFC 9457 problem details with a stable `code`.

| Endpoint | Behaviour |
|---|---|
| `POST /api/direct-conversations` | Body `{ "user_id": "<UUID>" }`; 201 when created, 200 for the existing conversation. |
| `GET /api/direct-conversations` | Conversations with the other user's id, display name and avatar URL, last-message preview, unread count and whether the current user blocked the other. |
| `GET /api/direct-conversations/{id}/messages` | History in descending order; `limit` 1 to 50 (default 50), `before` is the previous opaque `next_cursor`. |
| `POST /api/direct-conversations/{id}/read` | Advance the participant's read mark; 204. |
| `PUT /api/users/{id}/block` / `DELETE /api/users/{id}/block` | Idempotently block or unblock; 204. History is preserved. |

**WebSocket.** After the normal `/api/ws` authentication, a client sends `dm.send` with an `id` and payload `{ "conversation_id": "<UUID>", "text": "...", "client_message_id": "<UUID>" }`. UUIDs use canonical form. The `dm.send` ack carries the request `id` and payload `{ "id": "<message UUID>", "sent_at": "<timestamp>" }`: it confirms durable acceptance, not delivery. A `dm.message` frame carries the message to the recipient's connected sessions and the sender's other sessions; it omits `client_message_id`. The authenticated client does not choose its private Redis channel. The ephemeral `dm.typing` frame carries `{ "conversation_id": "<UUID>", "is_typing": true }` (or `false`); it reaches the other participant only and is not stored. Errors use the shared `error` frame and preserve the request id.

The service checks participation, blocking, text, idempotency, rate limit and moderation. Text is limited to 1000 cleaned characters. An unknown or deleted user returns `USER_NOT_FOUND`; messaging oneself returns `CANNOT_MESSAGE_SELF`; a nonparticipant sees `CONVERSATION_NOT_FOUND`; either direction of blocking prevents sending with `USER_BLOCKED`. Retrying the same sender/key with different content returns `DIRECT_IDEMPOTENCY_CONFLICT`. The provisional moderator approves all messages until TG-81.

**Durability.** PostgreSQL commits the message and its outbox entry in one transaction. A dispatcher started with the app retries pending entries after a failed publication; delivery is at least once, so clients deduplicate by stable message id. A completed block before dispatch cancels publication of a pending entry while preserving history. Redis failure at the rate limiter rejects a new send before persistence; a publication failure or timeout after acceptance leaves the outbox pending. These semantics and their difference from the original literal TG-65 criterion are recorded in [ADR-0034](../obsidian_vault/decisions/0034-outbox-xat-directe.md), currently proposed.

`CHAT_RATE_LIMIT_MESSAGES` and `CHAT_RATE_LIMIT_WINDOW_SECONDS` configure the message limit (defaults 10 per 10 seconds), using the shared chat counter. Typing uses a separate Redis counter with the same configured limit and window. `REDIS_SOCKET_TIMEOUT_SECONDS` (default 2) bounds the combined Redis publication for a direct message. Redis `PUBLISH` returns the number of recipient-channel subscribers at publication time: when it is zero, the dispatcher calls `PushNotifier`. This is an instantaneous estimate, not a delivery receipt. The push is sent by `FcmPushNotifier` (TG-73, see [Push notifications](#push-notifications-fcm-tg-73)); it is best effort and never fails the send.

## Testing and quality

- Test pyramid: ~60 % unit, ~30 % integration (ephemeral PostgreSQL/PostGIS and Redis, API with `httpx.AsyncClient`, external APIs mocked with `respx`) and ~10 % E2E (Maestro on the mobile app and Playwright on the admin; planned, US #361).
- Coverage targets: domain ≥ 80 %, application ≥ 70 %, new code in each PR ≥ 90 % and global ≥ 80 % (enforced by the SonarQube Cloud Quality Gate).
- Contract tests (TG-360): `tests/integration/test_api_contract.py` fuzzes the API with schemathesis (needs PostgreSQL and Redis; skipped without `POSTGRES_HOST`/`REDIS_HOST`), and `tests/unit/infrastructure/test_openapi_copy.py` fails if `frontend/openapi/openapi.json` is stale. Regenerate it with `uv run python -m scripts.export_openapi` and then `pnpm api:generate` in `frontend/`.
- `test_every_revision_can_be_undone` (`tests/integration/test_alembic.py`) downgrades to `base`: **locally it wipes the database `POSTGRES_HOST` points at**.
- NFR thresholds verified by tests: cached resources ≤ 200 ms, proximity queries ≤ 150 ms, private endpoints reject requests without a valid session (401/403).

## Conventions

- GitFlow: `main` (production, triggers CD), `develop` (integration, CI), `feature/*`, `release/*`, `hotfix/*`. No direct push to `main`/`develop`.
- Every PR to `develop` needs green CI and approval from someone other than the author.
- Definition of Done: acceptance criteria met, subtasks closed, merged to `develop` via a reviewed PR with passing checks.

## Related

[Frontend](../frontend/README.md) · [Infrastructure](../infra/README.md) · [Obsidian vault](../obsidian_vault/README.md)

## Team

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio

## E2E backend fixtures (TG-361)

Use a disposable PostgreSQL/PostGIS database and Redis instance. Set `APP_ENV=e2e`,
`E2E_LOGIN_ENABLED=true`, `POSTGRES_DB=perseida_e2e` and `REDIS_DB=15`; the
PostgreSQL host must be `db` or loopback, and the Redis host `cache` or loopback.
Configure the remaining database, Redis, JWT, Google client and NASA settings as
usual, using synthetic test-only values. Apply migrations with `alembic upgrade
head`, then run `python -m app.infrastructure.e2e.seed` before starting the API.

**The seed resets mutable database tables and flushes Redis database 15.** Never
point it at data you need to keep; hostname checks cannot prove a service is
disposable. Rerun it between tests only while other tests are stopped. The seed
uses a stable event and room ID, with the event starting tomorrow at 12:00 UTC;
the date changes with the UTC day so it remains visible. The test login is
absent by default and app startup rejects it in production. In E2E mode event
refresh, scheduled jobs, external HTTP from the application's lifespan clients,
and FCM are disabled. Keep the environment network-isolated as well.

The seeded APOD image URL points at loopback to prevent external requests; there
is currently no local HTTPS image server, so the image itself will not render.
The APOD text remains available. This fixture does not verify image rendering.
