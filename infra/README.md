# Perseida · Infrastructure

**English** | [Català](README.ca.md) | [Español](README.es.md)

> 🚧 **Under construction.** The project is in its inception/first-sprint phase. Contents below describe the **planned** state defined in the project documentation and may change.

Docker and deployment configuration of **Perseida**, a multiplatform app for astronomy outreach and tracking of astronomical events (PES project, UPC-FIB). It defines how the whole system runs locally and in production.

## Deployment overview

Everything runs on **a single server provided by Virtech**, orchestrated with **Docker Compose** (Kubernetes was explicitly discarded: with one physical host it only adds control-plane overhead and the single point of failure remains the server).

```mermaid
flowchart TB
    PHONE[Android app] -- HTTPS / WSS: 443 local, 40431 prod --> NPM
    ADMIN[Admin browser] -- HTTPS SPA + REST --> NPM
    subgraph VIRTECH[Virtech server - Docker Compose]
        NPM[nginx-proxy-manager<br/>TLS, proxy_pass, media + admin SPA]
        API[api<br/>FastAPI: REST + WebSocket + APScheduler]
        MOD[moderation<br/>SingGuard + Falconsai<br/>profile moderation, not in production]
        REDIS[(redis 8<br/>cache + pub/sub)]
        PG[(postgres 18 + PostGIS)]
        VOL[(media volume)]
        NPM -- proxy_pass --> API
        API -. async moderation worker, off in production .-> MOD
        API --> REDIS
        API --> PG
        API --- VOL
        NPM --- VOL
    end
    API --> NASA[NASA Open APIs]
    API --> OTHER[Weather / light pollution APIs]
    API --> FCM[Firebase Cloud Messaging]
    PHONE -- OAuth2 + PKCE --> GOOGLE[Google Identity]
    API -- JWKS --> GOOGLE
    GHA[GitHub Actions] -- push image --> GHCR[GHCR]
    GHA -- SSH: render .env + compose up --> VIRTECH
    VIRTECH -- pull image --> GHCR
```

## Services (Docker Compose)

| Service | Role |
|---|---|
| `nginx-proxy-manager` | Single entry point: HTTPS/TLS (managed certificates), proxy to the API, WebSocket upgrade, serves user media from the shared volume and the static admin panel bundle. |
| `api` | Backend image `perseida-api:<git-sha>`. One process: REST + WebSocket + APScheduler. Runs Alembic migrations at the entrypoint before starting. |
| `postgres` | PostgreSQL 18 + PostGIS, `pgdata` volume (source of truth). |
| `redis` | Redis 8, cache with TTL and pub/sub. Nothing essential lives only here. |
| `moderation` | Local moderation service: spam rules + SingGuard-0.8b (text) and Falconsai (images). Behind the `moderation` profile; production does not start it (see below). |

### Moderation service

- **Models:** text goes through spam rules and then SingGuard-0.8b; images through `Falconsai/nsfw_image_detection`. Everything runs locally and nothing is downloaded at run time.
- **Limits:** `cpus: "1.0"`, `mem_limit: 2300m`, with a healthcheck on `/health`.
- **Network:** only on the `internal` network, with no published ports. `api` does not depend on it to start.
- **Profile:** `moderation`. Without enabling it the service does not start, and **production does not start it**.
- **Image:** `perseida-moderation:latest` is built locally and is not published to any registry.
- **State:** the backend has a client, but no feature uses it yet.

Commands, contract, versions and licences: [service README](moderation/README.md) (in Catalan). Decision: [ADR-0041](../obsidian_vault/decisions/0041-moderacio-local-asincrona-amb-singguard-i-falconsai.md).

## CI/CD (GitHub Actions)

- **CI** on every PR to `develop`/`main`, with path filters and cached `uv`/`pnpm` dependencies: format, linters and types → tests with coverage → SonarQube Cloud → Quality Gate. Required to merge.
- **CD** on every push to `main` (release or hotfix merge):
  1. Build the backend image (the `image` job reuses `backend-docker.yml`), tag it with the `git-sha` (`sha-<7 characters>`) and push it to **GHCR**, even if no backend file changed.
  2. Connect to the Virtech server over **SSH**, copy `docker-compose.yml`, `deploy.sh` and `backup-db.sh`, render `.env` from the GitHub secrets and variables (`chmod 600`) and run `deploy.sh`: pull the image, `docker compose up` and a healthcheck with a timeout.
  3. If the healthcheck fails, roll back automatically to the previous version and fail the job.
  4. Publish the frontend **APK** in a GitHub release.
- Versioning: SemVer starting at `0.1.0`, one release per sprint, automated by the pipeline.
- Rollback: automatic when the healthcheck fails, manual with `deploy.sh --rollback <tag>` (see *Production deployment (CD)* below).
- The repository also contains an automation that unblocks Taiga user stories, tasks and issues (`.github/workflows/taiga-unblock.yml`, every 15 minutes): it clears the block when every `#N` in its block note (`Bloquejada per: #31, #33`) is closed. Format and details in `obsidian_vault/convencions/definition-of-done.md`.

## GHCR — Package permissions and visibility

The backend image is published to **GitHub Container Registry** (`ghcr.io`) under the organization's namespace:

```
ghcr.io/pes2627q1-21-gei-upc/perseida-api:<tag>
```

### Automatic permissions (GITHUB_TOKEN)

The CI/CD workflow uses the built-in `GITHUB_TOKEN` — no PAT or manual secret needed:

| Scope | Why |
|---|---|
| `contents: read` | Clone the repository in the runner |
| `packages: write` | Push image to GHCR and update package metadata |

GitHub automatically **downgrades** `packages` to `read` on pull requests from external forks, so no unauthorized fork can publish images.

### Pulling and running the image (docker pull and run)

To pull the image from GHCR:

```bash
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:latest
# or by commit SHA or branch tag:
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:sha-a1b2c3d
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:develop
```

To run the API container standalone (outside Docker Compose), pass the required environment variables:

```bash
docker run -d \
  --name perseida-api \
  -p 8000:8000 \
  -e POSTGRES_DB=perseida \
  -e POSTGRES_USER=perseida \
  -e POSTGRES_PASSWORD=secret \
  -e POSTGRES_HOST=localhost \
  -e POSTGRES_PORT=5432 \
  -e REDIS_HOST=localhost \
  -e REDIS_PORT=6379 \
  ghcr.io/pes2627q1-21-gei-upc/perseida-api:latest
```

### Backend environment variables

The FastAPI backend service (`perseida-api`) uses the following environment variables:

| Variable | Required | Description | Example |
|---|---|---|---|
| `POSTGRES_DB` | Yes | PostgreSQL database name | `perseida` |
| `POSTGRES_USER` | Yes | Database user | `perseida` |
| `POSTGRES_PASSWORD` | Yes | Database password | `secret` |
| `POSTGRES_HOST` | Yes | PostgreSQL host or service name | `postgres` or `localhost` |
| `POSTGRES_PORT` | Yes | PostgreSQL port | `5432` |
| `REDIS_HOST` | No | Redis host or service name | `cache` or `localhost` |
| `REDIS_PORT` | No | Redis port | `6379` |
| `APP_ENV` | No | Runtime environment (`local`, `production`) | `production` |
| `API_IMAGE_TAG` | No | Tag or commit SHA of backend image in GHCR (used for rollbacks) | `latest` or `sha-a1b2c3d` |
| `GOOGLE_CLIENT_IDS` | Yes | Accepted audiences of the Google ID tokens: OAuth clients (web, Android, iOS), comma-separated | `1234-web.apps.googleusercontent.com,5678-ios.apps.googleusercontent.com` |
| `JWT_SECRET` | Yes | Secret for session JWT signing (at least 32 characters) | `<output of openssl rand -hex 32>` |
| `NASA_API_KEY` | Yes | NASA API key for the APOD (the API does not start without it); `DEMO_KEY` works locally, rate-limited | `<key from https://api.nasa.gov>` |
| `ACCESS_TOKEN_MINUTES` | No | Expiration time for access tokens in minutes (default: 15) | `15` |
| `REFRESH_TOKEN_DAYS` | No | Expiration time for refresh tokens in days (default: 30) | `30` |
| `CORS_ALLOWED_ORIGINS` | No | Browser origins allowed by CORS, comma-separated (default: `https://perseida.duckdns.org:40431`, `https://perseida.duckdns.org` and the local Expo and API ports `8081`, `19006` and `8000` on `localhost`/`127.0.0.1`). Setting it replaces the defaults | `https://perseida.duckdns.org:40431,http://localhost:8081` |
| `CORS_ALLOWED_ORIGIN_REGEX` | No | Extra origins allowed by CORS, as a regular expression (default: none) | `http://localhost:\d+` |

### First-time setup: make the package public (one-time, manual)

When the image is pushed for the first time, GitHub creates the package as **private** by default. For an open academic project, make it **public** using the GitHub web UI:

1. Go to the repository on GitHub: `https://github.com/pes2627q1-21-gei-upc/perseida`.
2. Click **Packages** (right sidebar) → `perseida-api`.
3. Click **Package settings** (package settings sidebar).
4. Under the **Danger Zone** section, click **Change visibility** and select **Public**.

### Link the package to the repository (one-time, automatic)

The first time the workflow pushes the image, GitHub links the package to the repository through the `org.opencontainers.image.source` label, which `docker/metadata-action` sets automatically to the repository URL. `github.repository_owner` only decides which account owns the package. No manual action needed.

## Production deployment (CD)

`.github/workflows/cd.yml` runs on every push to `main` (and manually from `main`). A push or PR to `develop` or to a `feature/*` branch never triggers it. Jobs, in order: `verify-config` (checks every secret and variable, before touching the server) → `image` (build and push to GHCR) → `deploy` (environment `production`).

> **No secret ever goes into the repository.** Secrets and variables live only in GitHub (**Settings → Secrets and variables → Actions**); this README lists their *names*, never their values. `.env` is generated on the server and is git-ignored. Create them as **repository** secrets and variables, not as secrets of the `production` environment: `verify-config` does not use that environment and would report them as missing.

### Required secrets and variables

`verify-config` lists every missing name and fails before touching the server. The names come from `infra/.env.example` (minus the ones below that are set elsewhere) plus the `SSH_*` ones. The names marked Secret must be secrets: `verify-config` also fails if one of them exists only as a variable, because a variable shows unmasked in the public logs. The rest can be either. Values cannot contain a line break or a single quote.

| Name | Type | What it is |
|---|---|---|
| `SSH_HOST` | Secret | Host the runner connects to (the public NAT name of the Virtech VM) |
| `SSH_PORT` | Secret | SSH port (currently the NAT port that reaches the VM's `8089`) |
| `SSH_USER` | Secret | SSH user on the VM |
| `SSH_PRIVATE_KEY` | Secret | Private half of the dedicated deploy key (ed25519) |
| `SSH_KNOWN_HOSTS` | Secret | Host key line(s) of the server, e.g. from `ssh-keyscan -p <port> <host>`; the connection never disables host key checking |
| `POSTGRES_PASSWORD` | Secret | Production database password (random, only for production) |
| `POSTGRES_DB`, `POSTGRES_USER` | Secret | Production database name and user |
| `JWT_SECRET` | Secret | Session JWT key, at least 32 characters (`openssl rand -hex 32`) |
| `NASA_API_KEY` | Secret | NASA API key for the APOD (<https://api.nasa.gov>) |
| `SPOTWISE_API_TOKEN` | Secret | Token of the Spotwise spaces service for the meeting points (TG-352); Spotwise hands it out privately |
| `SPOTWISE_URL` | Variable (optional) | Spotwise base URL. In production use the private address `http://172.16.4.42:8080`: the public NAT port `:40420` is not reachable from inside the server. Without it the app uses its default URL |
| `FCM_CREDENTIALS_JSON` | Secret | Firebase service account JSON, on one line, to send push notifications (TG-73); required by the CD (`verify-config`); the API alone starts without it, with push disabled |
| `POSTGRES_PORT` | Variable | Database port |
| `BACKUP_KEEP` | Variable | Database backups kept before the oldest is deleted (integer >= 1, `5`); see *Database backups* |
| `POSTGRES_HOST` | Variable | `postgres` (network alias of the database service) |
| `REDIS_HOST` | Variable | `redis` (network alias of the cache service) |
| `REDIS_PORT`, `CACHE_DEFAULT_TTL_SECONDS` | Variable | Redis port and default cache TTL |
| `SCHEDULER_ENABLED`, `SCHEDULER_TIMEZONE` | Variable | Scheduler switch and IANA time zone |
| `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` | Variable | Seconds between runs of the event reminders job (`300`) |
| `APP_ENV` | Variable | `production` |
| `GOOGLE_CLIENT_IDS` | Variable | OAuth client ids (web, Android, iOS), comma-separated; public values |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | Variable | Session lifetimes (`15` and `30`) |
| `HTTP_PORT`, `HTTPS_PORT` | Variable | Ports nginx-proxy-manager publishes on the VM (`8080` and `8081`; only `8080`–`8088` are reachable from outside) |

Not set in GitHub: `API_IMAGE_TAG` (`deploy.sh` sets it to the commit's image), `BACKUP_DIR` (optional; defaults to `~/perseida/backups`, see *Database backups*), `NPM_ADMIN_PORT` (defaults to `81`, only on `127.0.0.1`), `PORT` (local development only) and `GITHUB_TOKEN` (automatic).

Server prerequisites: Docker Engine with Compose 2.22 or later (`pull --policy`), `flock` (from `util-linux`), the SSH user in the `docker` group and `/opt/perseida` writable by that user.

### How `.env` is generated

`infra/scripts/render_env.py` builds it from the secrets and variables of the run:

1. `check` fails, naming the missing variables, if any name of `infra/.env.example` (or any `SSH_*`) has no secret or variable.
2. `mask` registers every secret value with `::add-mask::`, so it appears as `***` in the logs.
3. `render` writes `NAME='value'` lines to the standard output. The runner pipes them over SSH to a temporary file on the server created with `umask 077`; the file is checked to be non-empty, set to `chmod 600` and moved to `/opt/perseida/.env` in one step, so a failed render never overwrites a good `.env`. The `.env` never touches the runner's disk, the repository or the logs.

The server pulls the image from GHCR with the job's temporary `GITHUB_TOKEN` (`docker login` over stdin, `docker logout` at the end), so the package can stay private.

`BACKUP_KEEP` is rendered into the `.env` like any other variable; `BACKUP_DIR` is optional (`ENV_OPTIONAL` in `cd.yml`): it is rendered only if a GitHub variable with an absolute path exists, because GitHub does not accept empty variables. `deploy.sh` reads only those two names from the `.env`, never the secrets.

### Automatic rollback

`deploy.sh <tag>` pulls the image if it is missing, makes a database backup if there are pending migrations (see *Database backups*), runs `docker compose up -d` and waits up to `HEALTH_TIMEOUT` seconds (120 by default) for `GET /api/health` to answer 200 with `status: ok` (Compose itself may give up sooner, when the container's own healthcheck gives up, about 65 s with the current settings; the outcome is the same). When it does, the tag is saved in `/opt/perseida/.deployed-tag`. When it does not:

1. The API is stopped.
2. **Probe:** the previous image (the tag in `.deployed-tag`) is started **without migrations** and with the same `.env`, in a temporary container.
   - If it does not respond, the cause is the configuration or the infrastructure, not the new code: **nothing is undone** (the data is kept), the API stays stopped and the job fails telling you to fix the secret or variable and run the CD again.
   - If it responds, the cause is the new code or its migrations and the rollback goes on.
   - Even if it responds, if the `.env` variable names differ from the last good deployment (`.deployed-env`, names only), nothing is undone either: a new variable that is missing or wrong makes the new version fail but not the probe. The API stays stopped and the job fails telling you to check the secrets and variables. Without `.deployed-env` (first deployment after this check) it is treated as changed, which is the safe case.
3. A backup of the database is made first (see *Database backups*); if it fails, nothing is undone and the API stays stopped. Then the Alembic migrations are undone down to the revision of the previous image (`alembic downgrade`, run with the new image, which is the one that has the new migrations).
4. The previous image is started normally and the healthcheck is checked again.
5. The job **always fails**, even if the rollback worked.

The probe runs in a temporary container named `perseida-probe`, with the scheduler disabled (`SCHEDULER_ENABLED=false`), and waits up to `PROBE_TIMEOUT` seconds (60 by default); it ends earlier if the container exits. If the probe cannot even be created (for example the previous image is no longer on the server and cannot be pulled), nothing is undone either and the job fails saying so. A lock (`/opt/perseida/.deploy.lock`, with `flock`) keeps a manual `--rollback` from running at the same time as a deployment; without `flock` the script only warns and goes on. Before starting a new version, the script saves its tag in `.attempted-tag`; it is removed when a deployment or a rollback ends well. If the CD leaves the API stopped without undoing anything (configuration, a probe that cannot be created, or changed variable names), the schema may be newer than `.deployed-tag`, because the new image has already applied its migrations. You have two ways out: fix the secret or variable and run the CD again, or go back to the previous version with `./deploy.sh --rollback <previous-tag>`, which undoes the migrations with the `.attempted-tag` image (the one that knows them) and therefore deletes their data.

The rollback restores the image and the database schema, **not the `.env`**: it has already been rewritten with the current secrets and variables (so the first deployment after `GOOGLE_CLIENT_ID` became `GOOGLE_CLIENT_IDS` cannot roll back to an image from before that change either). If a deployment fails because of a wrong value (for example a bad key), the probe detects it, because the previous image fails the same way: nothing is undone; fix the secret or variable and run the CD again. The healthcheck checks PostgreSQL (`SELECT 1`) and Redis (`PING`) with a 2 s limit each (TG-49): if PostgreSQL is down, `status` is `down`, so, from the deployment after the one that ships TG-49 (the probe runs the previous image), a database that is down also fails the probe and nothing is undone; Redis down only marks `components.redis` as `down`, because it is just a cache. The very first deployment has no previous version, so it only fails. Container logs are not printed in the workflow (they are public); read them on the server with `docker compose logs api`.

### Manual rollback to a specific version

```bash
ssh -p <port> <user>@<host>
cd /opt/perseida
cat .deployed-tag                                          # version running now
docker images ghcr.io/pes2627q1-21-gei-upc/perseida-api    # versions still on the server
./deploy.sh --rollback sha-a1b2c3d
```

If the target image is no longer on the server, log in to GHCR first (`docker login ghcr.io -u <github-user>` with a token that has `read:packages`). The script undoes the migrations down to the revision of that version using the image of the last failed attempt (`.attempted-tag`) if there is one, otherwise the one in `.deployed-tag`; it starts it, checks the healthcheck, updates `.deployed-tag` and removes `.attempted-tag`.

> **Data warning:** undoing a migration drops the tables and columns it created, together with their data. Before the downgrade the script makes a backup of the database (see *Database backups*) and, if it fails, it undoes nothing; restoring that backup is manual and the data written after it is lost. Roll back to a version far behind only knowing that.

### Database backups

Before the new image migrates the database, and before any `alembic downgrade`, `deploy.sh` runs `infra/scripts/backup-db.sh` (the CD copies it to `/opt/perseida/` next to `deploy.sh`), which makes a `pg_dump -Fc` of the production database inside the `db` container. Decision and discarded alternatives: [ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md).

- **Where:** `~/perseida/backups/` of the deploy user, or the directory in `BACKUP_DIR`; it must be outside the `perseida_pgdata` volume. The directory is created with mode 700 and the files with 600.
- **Name:** `perseida-<UTC YYYYMMDDTHHMMSSZ>-<git-sha without the sha- prefix>[-<Alembic revision>].dump`. The revision is the one the database had when the copy was made.
- **Check:** the dump is written to a temporary file, must not be empty and must be readable by `pg_restore --list`; only then does it get its final name.
- **Rotation:** the `BACKUP_KEEP` most recent ones are kept (5 by default) and the rest are deleted, only after a good copy.
- **When it is made:**
  - Before starting a new version, **only if there are pending migrations**: the current revision of the database (`alembic_version`) differs from the `head` of the new image. If the `head` cannot be known, the copy is made anyway.
  - **Always before an `alembic downgrade`**: the automatic rollback and `deploy.sh --rollback`. If the copy fails, the downgrade is not run; in the manual rollback the API is not touched (the copy is made before stopping it), and in the automatic one it was already stopped and stays so.
- **When it is skipped (with a warning):** if there is no `db` container at all or the `alembic_version` table does not exist (empty database, the first deployment). If the `db` container **exists but is stopped**, or the revision **cannot be read** (psql fails: connection, recovery, authentication), that is not an empty database: the copy fails (start `db` and run the deploy again).
- **If it fails** (the revision cannot be read, `pg_dump` exits with an error, the file is empty, the check fails or there is no space): the deployment stops **before starting the new image**; no migration is applied, `.deployed-tag` is not touched and the job fails. The previous copies are kept.
- **Variables:** `BACKUP_KEEP` is a GitHub variable (`5`) rendered into `.env`. `BACKUP_DIR` is optional: create a GitHub variable `BACKUP_DIR` with an **absolute path** (`~` is not expanded) and the CD renders it into `.env` on every deploy; without it (GitHub does not accept empty variables) the script uses the default directory. Do not edit the server's `.env` by hand: each deploy rewrites it. `deploy.sh` only reads these two names from the `.env`. The script never prints passwords or database contents: the workflow logs are public.

The copies are on the same VM: they do not protect against losing the server or its disk. Restoring is manual (next section).

### Restore a backup

> **This is manual, never automatic, and destructive.** Nothing restores a backup on its own. You do it by hand on the server, over the production database, which is dropped and recreated **empty** before restoring: everything written after the backup is lost. Use it only when you know which backup you want.

The backups are `pg_dump -Fc` files in `~/perseida/backups` (or `BACKUP_DIR`), named `perseida-<UTC>-<git-sha>-<revision>.dump`: date, deployed version and the Alembic revision of the schema. The restore was tried locally with Docker Compose (dump read from the host through standard input, `pg_restore` in the `db` container): same tables, same row counts and the PostGIS data intact.

1. **Connect and choose the backup** (`ls`), noting the revision in its name.
2. **Stop the API**, so nothing writes while the database is replaced.
3. **Recreate the database empty** (`dropdb --force` and `createdb`). The credentials come from the `db` container's environment (`$POSTGRES_USER`, `$POSTGRES_DB`): never type them.
4. **Restore** with `pg_restore --no-owner`, feeding the dump by standard input.
5. **Check:** the revision printed by `psql` must be the one in the file name (check tables and rows too if you can).
6. **Start the API with a specific image and check the healthcheck:** `API_IMAGE_TAG=<tag> docker compose up -d api`, with a tag whose Alembic revision is the same as or later than the dump's (the file name carries the git-sha, so `sha-<git-sha>` is the image that was being deployed, and the revision). Without `API_IMAGE_TAG`, Compose uses `latest`. The entrypoint runs `alembic upgrade` on start: with a newer image than the dump's revision it upgrades the restored schema; with an older one it **fails**, so never use an image older than the dump's revision. Do **not** use `deploy.sh --rollback` to restore: it undoes migrations. Then `docker compose ps api` must end up `healthy` (the container's own check, the same as `GET /api/health`).

```bash
ssh -p <port> <user>@<host>
cd /opt/perseida
ls -1 ~/perseida/backups
docker compose stop api
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T db sh -c 'pg_restore --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ~/perseida/backups/perseida-<UTC>-<sha>-<revision>.dump
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select version_num from alembic_version"'
API_IMAGE_TAG=sha-<git-sha> docker compose up -d api
docker compose ps api
```

To inspect a backup without touching production, restore it into another database (`createdb ... perseida_restore`, then the same `pg_restore` with `-d perseida_restore`) and compare.

### SSH access for the team

The VM only accepts keys (password login is disabled). Everyone who has access adds a teammate's **public** key with `infra/scripts/add-team-key.sh`: it asks for a name and the public key, rejects private keys and RSA keys below 3072 bits and appends it to `authorized_keys` without duplicates. The deploy key (`SSH_PRIVATE_KEY`) is separate from personal keys.

## Push notifications (Firebase, TG-73)

The API sends push notifications through Firebase Cloud Messaging (FCM). One-time manual setup (it is not automated):

1. In the [Firebase console](https://console.firebase.google.com) create a project and add an **Android** app with the package `app.perseida`.
2. Download `google-services.json` from the app settings. It is needed only to build the Android app (`android.googleServicesFile` in `frontend/app.json`); **never commit it** (it is git-ignored).
3. In *Project settings > Service accounts* generate a new private key (a JSON file). Make it a single line (e.g. `jq -c . key.json`) and store it as the GitHub secret `FCM_CREDENTIALS_JSON`. Never commit it, paste it in a chat or write it to the vault.
4. `verify-config` in `cd.yml` requires the secret; `FCM_CREDENTIALS_JSON` is listed in `ENV_SECRET_ONLY`, so it can only be a secret, never a variable.

Without the secret (local runs, CI) the API starts anyway with push disabled and logs it once.

## Android app (APK)

The workflow `.github/workflows/android-release.yml` builds, signs and publishes the APK ([ADR-0029](../obsidian_vault/decisions/0029-apk-android-a-github-releases-amb-obtainium.md)).

**GitHub configuration**, in the `android-release` environment (restricted to `main` and to `v*.*.*` tags):

| Type | Name |
|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_RELEASE_CERT_SHA1`, `GOOGLE_SERVICES_JSON_BASE64` |
| Variable | `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` |

**Create a release:** after merging the `release/*` branch into `main`, run `git tag vX.Y.Z <main commit>` and `git push origin vX.Y.Z`.

**Test without publishing:** only from `main`, because the `android-release` environment rejects any other branch. Actions → Android release → Run workflow, with `main` selected, a version such as `0.1.0-test` and `publish` off. The APK stays as an artifact.

**If the keystore is lost:** new versions cannot be installed over old ones. Generate a new keystore, register its SHA-1 in the Google Cloud Android OAuth client, update the secrets and ask everyone to reinstall the app.

## Configuration and secrets

- Secrets and variables live in GitHub **Secrets and variables**; the CD job generates `.env` on the server. `.env` is **never** committed; a value-free `.env.example` is the template.
- Pinned versions: PostgreSQL 18 (+ PostGIS), Redis 8 and the moderation models (revisions in the [service README](moderation/README.md)).
- Two environments only: **local** (same Docker Compose) and **production** (Virtech). No staging.

## Planned structure

```
infra/
├── docker-compose.yml          # base service definitions and production deployment
├── docker-compose.override.yml # local development override (bind mount, dev ports)
├── .env.example
├── nginx-proxy-manager/        # proxy configuration
├── moderation/                 # moderation service: code, tests and Dockerfile
└── scripts/
    ├── deploy.sh                # runs on the server: pull, backup, up, healthcheck, rollback
    ├── backup-db.sh             # runs on the server: pg_dump -Fc before migrating, with rotation
    ├── render_env.py            # CD: checks secrets/variables and renders .env
    ├── add-team-key.sh          # adds a teammate's public SSH key to the VM
    └── test-backend-docker.sh   # local validation and smoke test of perseida-api
```

> **Compose structure:** We use `docker-compose.override.yml` for local development (which Docker Compose merges automatically) so that production runs purely with `docker-compose.yml` (using GHCR images and without exposing internal ports), avoiding service duplication.

## Local validation and testing (backend Docker image)

To validate the Docker image build, container security, and runtime health locally before pushing:

```bash
# Full test suite: Hadolint + actionlint + build + security + smoke test
./infra/scripts/test-backend-docker.sh

# Or reuse an already-built image (e.g., perseida-api:local)
./infra/scripts/test-backend-docker.sh --image=perseida-api:local --skip-build
```

## Run locally

```bash
cd infra
cp .env.example .env          # fill in local values, never commit .env
docker compose up -d --build  # starts db, cache, api and reverse-proxy
docker compose ps             # verify health status (healthy)
docker compose logs -f api    # follow API logs with hot-reload
docker compose down           # stop containers preserving data volumes
```

### E2E photo serving (TG-924)

The E2E Compose stack uses its own disposable `e2e_media` volume: a one-shot `media-init` gives the empty volume to API uid `1001`, the API writes to `/app/media`, and the gateway mounts it read-only at `/media` and serves `/media/...` like the production proxy. It never uses the production `media_data` volume. Start the stack through the gateway:

```bash
docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
bash infra/scripts/test-e2e-media.sh
docker compose -f infra/docker-compose.e2e.yml ps
curl -i http://127.0.0.1:8000/api/health
# Use the image_url path returned by the API:
curl -i http://127.0.0.1:8000/media/posts/<uuid>.jpg
```

The integration check writes a probe file through the API, verifies that Nginx serves it, and confirms the gateway mount is read-only. CI runs it against the real E2E services.

If the API accepts a post but the gateway does not serve `/media/`, the post and photo remain in the E2E database and volume; restoring the media route makes the same photo available without reposting. Stopping the gateway also removes access to the API in this Compose stack, so a negative test should disable only the static media route while leaving the API proxy active. Remove all E2E containers and disposable volumes after testing:

```bash
docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans
```

For a USB-connected Android device, use `adb reverse tcp:8000 tcp:8000` and build the E2E app with `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`; the full Pixel steps are in [the E2E guide](../obsidian_vault/guies/proves-e2e.md).

## Known limitations (accepted for an academic project)

No horizontal scaling; the server is a single point of failure. The only backups are those the CD makes before migrating or undoing migrations ([ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md)), on the same VM: there are no periodic backups and none outside the server.

## Related

[Backend](../backend/README.md) · [Frontend](../frontend/README.md) · [Obsidian vault](../obsidian_vault/README.md)

## nginx-proxy-manager

nginx-proxy-manager (NPM) keeps its proxy hosts and certificates in its own database (the `npm_data` volume), so they cannot be versioned: follow these steps to recreate them. The advanced nginx configuration can be versioned and lives in `nginx-proxy-manager/`.

A single proxy host serves everything from the same origin:

| Path | Served by |
|---|---|
| `/api/...` | `api:8000` (REST API; health check at `/api/health`) |
| `/api/ws` | `api:8000` with the WebSocket upgrade (chat, TG-63) |
| `/api/events` and `/api/events/` | `api:8000` with a shared request limit (public endpoints for Spotwise, TG-351, TG-643) |
| `/media/` | NPM itself, from the `media_data` volume (user media) |
| `/admin/` | NPM itself, from the `admin_dist` volume (admin panel SPA) |
| `/`, `/privacy`, `/terms` | NPM itself, from `nginx-proxy-manager/public` (public pages for Google Auth Platform, TG-343) |

### Ports and panel

| | Local | Production (Virtech) |
|---|---|---|
| HTTP / HTTPS | `80` / `443` | `HTTP_PORT=8080` / `HTTPS_PORT=8081`, reachable from outside as `40430` / `40431` through the UPC NAT |
| Public URL | `https://perseida.localhost` | `https://perseida.duckdns.org:40431` |
| Panel (port `81`) | `http://127.0.0.1:81` | SSH tunnel: `ssh -L 8181:localhost:81 -p <SSH_PORT> <SSH_USER>@<SSH_HOST>`, then `http://localhost:8181` |

The panel only listens on `127.0.0.1`, never from outside. The first time you log in, change the default administrator email and password; the password is never written in the repository. The port variables are described in [Production deployment (CD)](#production-deployment-cd); this configuration does not add any new ones.

> In production, *Force SSL* redirects `http://…:40430` to `https://…` on port 443, which the NAT does not open. Use the HTTPS URL with port `40431` directly.

### Certificate

- **Production:** *SSL Certificates → Add SSL Certificate → Let's Encrypt*, domain `perseida.duckdns.org`, *Use a DNS Challenge*, provider *DuckDNS*, credentials `dns_duckdns_token=<token>`. The token is typed only in the panel, never in the repository, Taiga or GitHub. A DNS challenge is needed because Let's Encrypt cannot reach port 80 through the NAT. This is task #326 of TG-89 in Taiga.
- **Local:** NPM cannot create a self-signed certificate. Generate one outside the repository and upload it as *Custom*:

  ```bash
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=perseida.localhost" -addext "subjectAltName=DNS:perseida.localhost" -keyout perseida.localhost.key -out perseida.localhost.crt
  ```

### Proxy host

*Hosts → Proxy Hosts → Add Proxy Host*:

1. **Details:** domain `perseida.duckdns.org` (local: `perseida.localhost`; not `localhost`, which NPM already reserves on port 443 and rejects the TLS handshake), scheme `http`, forward hostname `api`, forward port `8000`. Turn on *Block Common Exploits* and *Websockets Support*; leave *Cache Assets* off.
2. **SSL:** the certificate above, with *Force SSL* and *HTTP/2 Support*. Leave NPM's *HSTS* option off, because `security-headers.conf` already sends it.
3. **Advanced:** leave it empty. `nginx-proxy-manager/security-headers.conf`, `static.conf`, `websocket.conf` and `rate-limit.conf` are installed by the CD (issue #819): `infra/scripts/install-npm-advanced.sh` joins them, in that order, into `/data/nginx/custom/server_proxy.conf`, which NPM includes at the end of every proxy host's `server`. It runs `nginx -t` first: if nginx rejects them it puts the previous version back, does not reload and the CD step fails with the reason, so the proxy keeps serving what it had. Locally, after creating the host: `cd infra && sh scripts/install-npm-advanced.sh nginx-proxy-manager`.
   Never paste these files into *Advanced* too: each `location` would appear twice and nginx would reject the config. **Migration (once):** the first deploy that brings #819 fails at the step «Instal·lar la configuració avançada del proxy host» because *Advanced* still has the blocks; production does not change. Then empty *Advanced*, save and, straight away, run `cd /opt/perseida && sh install-npm-advanced.sh nginx-proxy-manager` on the server (the CD has already copied the files), or re-run the CD job. Check that `curl.exe -s -o NUL -w "%{http_code}" https://perseida.duckdns.org:40431/api/events` answers `200`, not `301` (TG-670).
4. **Check** (locally, with `-k` because the certificate is self-signed):

   ```bash
   curl -kI http://perseida.localhost/            # 301 to https
   curl -k https://perseida.localhost/api/health  # 200 from the API
   curl -kI https://perseida.localhost/admin/     # index.html of the SPA, with its CSP
   curl -kI https://perseida.localhost/media/<file>
   ```

   The chat endpoint `/api/ws` exists (TG-63, ADR-0030). The handshake must answer `101 Switching Protocols` (a `404` would mean the `api` image lacks a WebSocket library or the `location` is missing):

   ```bash
   curl -k -i -N --http1.1 --max-time 3 https://perseida.localhost/api/ws      -H "Connection: Upgrade" -H "Upgrade: websocket"      -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
   # HTTP/1.1 101 Switching Protocols  (curl then waits until --max-time)
   ```

   A real client (e.g. `wscat -n -c wss://perseida.localhost/api/ws`) then has to send, as its first frame, `{"type":"auth","token":"<access token>"}`: the server closes with code 4401 if that frame does not arrive within `WS_AUTH_TIMEOUT_SECONDS` (default 10) or the token is not valid. After authenticating, the server sends a `ping` every `WS_HEARTBEAT_SECONDS` (default 30). Both are optional variables of `api` (they are in `.env.example`), as are `WS_MAX_ROOMS` (default 20), `WS_MAX_FRAME_BYTES` (default 65536) and `WS_SEND_TIMEOUT_SECONDS` (default 5) and `WS_MAX_CONNECTIONS_PER_USER` (default 3). The heartbeat must stay well below `proxy_read_timeout` (3600 s in `websocket.conf`) so the proxy never sees the connection as idle.

### Request limit

The public events endpoints (`/api/events` and `/api/events/`, TG-351 and TG-51) keep the shared limit of 600 requests per minute and burst 100. The `/api/asteroids` endpoints keep their separate `asteroids_per_ip` limit because new designations call JPL. The UPC NAT means these Nginx request limits are shared by all clients; excess requests return `429` problem+json with `RATE_LIMITED`, `instance` and `Retry-After: 1`. The event details endpoint (`/api/events/{id}/details`, TG-55) keeps that general ingress limit. Its USNO outbound ceiling is provisional and process-wide: 30 calls per minute with burst 5, shared across callers and not derived from IP, `lat` or `lon`; no numeric USNO quota is publicly documented, and cache hits do not consume a token. The NPM `/api/events` location disables access and error logs because the default proxy logs include the full request URI; this also suppresses NPM error diagnostics for event routes. `rate-limit.conf` is installed by the CD with the rest of the advanced configuration (issue #819, see *Proxy host*).

Following and unfollowing (`POST` and `DELETE` of `/api/users/{id}/follow`, TG-62) have their own limit: zone `follow_per_ip` (10 requests per second, burst of 100, same key as the others) and the same 429 problem+json with `RATE_LIMITED` and `Retry-After: 1`. The `location` is a regex anchored to that path, so the profile and the lists of followers and followed keep out of the limit.

- The zone (`limit_req_zone`) must be in nginx's `http` block, which the *Advanced* tab cannot reach. It lives in `nginx-proxy-manager/http_top.conf`, which the Compose mounts at `/data/nginx/custom/http_top.conf` (not read-only: NPM `chown`s all of `/data` at startup and fails on a read-only file) (NPM includes it) and the CD copies to `/opt/perseida/nginx-proxy-manager/` with `infra/scripts/install-http-top.sh`: NPM makes the file root-owned at startup, so the script writes it with a one-off container of the NPM image (whether the proxy is running or not) when the deploy user can no longer overwrite it (hotfix 0.2.2).
- The location that applies it is `nginx-proxy-manager/rate-limit.conf` (installed by the CD in `server_proxy.conf`). It uses the zones and the maps `$events_problem_instance` and `$asteroids_problem_instance`, all defined in `http_top.conf`.

> **Order matters.** `rate-limit.conf` needs the zone and the map of `http_top.conf`. If they are missing, nginx does not start and the whole proxy host goes down.
>
> - **To enable it:** nothing to do by hand: the CD copies `http_top.conf` and reloads nginx before installing `rate-limit.conf`.
> - **To remove it** (or before a revert that drops the `http_top.conf` mount): first deploy without the `rate-limit.conf` locations (the CD installs the rest), and only then drop the mount.
> - **If the zone key changes** (`$binary_remote_addr` → `$realip_remote_addr` in TG-643, or the revert of that change): a reload does not apply it. nginx rejects a live zone with a different key (`limit_req "events_per_ip" uses the "..." key while previously it used the "..." key`) and keeps the old configuration, yet the CD step still goes green: `nginx -t` does not compare against the live zone and `nginx -s reload` only sends the signal. No *Advanced* save is applied either until a restart. After that deploy, restart the proxy (a few seconds of downtime): `cd /opt/perseida && docker compose restart reverse-proxy`. Check it with `docker compose exec reverse-proxy nginx -T | grep limit_req_zone` (it shows the file, not the live zone, hence the restart), make sure `docker compose logs reverse-proxy` does not show that error, and only then run `sh install-npm-advanced.sh nginx-proxy-manager` again.

- `docker compose up` does not recreate the proxy when only the content of `http_top.conf` changes, so the CD validates and reloads nginx after each deploy (`nginx -t && nginx -s reload`). Locally: `docker compose exec reverse-proxy nginx -s reload`.
- Test: `bash infra/scripts/test-rate-limit.sh` (needs Docker; the CI `proxy` job runs it). `bash infra/scripts/test-npm-startup.sh` starts the real NPM image with the Compose mount of `http_top.conf` and checks that it boots and loads the zone, and that a read-only mount makes it fail (regression of hotfix 0.2.1). `bash infra/scripts/test-npm-advanced.sh` checks with the real NPM image that `install-npm-advanced.sh` installs the configuration without duplicating it and does not apply one that nginx rejects or that clashes with the *Advanced* tab (issue #819).
- The limit counts the address of the TCP connection (`$realip_remote_addr`), not `$remote_addr`: NPM trusts the `X-Real-IP` header when the request comes from a private network, and in production every request does (UPC NAT), so a client could pick its own key. The test checks it with a forged `X-Real-IP` on every request (TG-643).

### Public pages (Google Auth Platform)

Google requires a home page, a privacy policy and terms of service, all public, to publish the sign-in screen as *In production* (TG-343). They are static HTML in `nginx-proxy-manager/public/` (Catalan, Spanish and English on each page, no scripts), which the Compose mounts read-only at `/public` and the CD copies to `/opt/perseida/nginx-proxy-manager/public/`. `static.conf` serves them at `/`, `/privacy` and `/terms` (exact matches: every other path still goes to the API) with a CSP without scripts.

- **After the first deploy that brings them**, check (the CD installs the new `static.conf`):

  ```bash
  curl -sI https://perseida.duckdns.org:40431/ | head -1          # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/privacy | head -1   # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/terms | head -1     # HTTP/2 200
  ```

- Changing the text only needs a deploy: nginx reads the files on each request.
- Test: `bash infra/scripts/test-public-pages.sh` (needs Docker; the CI `proxy` job runs it).

**Deleting an account on request** (the privacy policy promises it within 30 days). There is no endpoint yet: accounts are deleted softly (`deleted_at`) and several tables refer to `users` with `RESTRICT`. On the server, with the email of the request:

```bash
cd /opt/perseida
# 1. Google identifier (session key in Redis) and user id.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -c "SELECT u.id, i.subject FROM users u JOIN user_identities i ON i.user_id = u.id WHERE u.email = '<email>';"
# 2. Images of their posts (TG-96): the cascade of step 3 deletes the rows, not the files that
#    NPM serves publicly from media_data, so write down their paths (posts/<uuid>.jpg) first.
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -At -c "SELECT image_path FROM posts WHERE user_id = '<id>' AND image_path IS NOT NULL;" > deleted-images.txt
# 3. Rows with RESTRICT first; deleting the user cascades to posts, chat messages, subscriptions and quiz answers.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -v ON_ERROR_STOP=1 -c "BEGIN; DELETE FROM user_achievements WHERE user_id = '<id>'; DELETE FROM daily_streaks WHERE user_id = '<id>'; DELETE FROM outings WHERE author_id = '<id>'; DELETE FROM user_identities WHERE user_id = '<id>'; DELETE FROM users WHERE id = '<id>'; COMMIT;"
# 4. Sessions: members of user_sessions:<subject> are <sid>:<kind>:<jti>, keys are session:<kind>:<jti>.
docker compose exec cache sh -c 'for m in $(redis-cli SMEMBERS user_sessions:<subject>); do redis-cli DEL "session:${m#*:}"; done; redis-cli DEL user_sessions:<subject>'
# 5. The image files of step 2 (the API user wrote them, so it can delete them).
#    deleted-images.txt always keeps the paths still to delete: it is replaced, by the ones that
#    failed, only once the loop has gone through the whole list. If `exec` fails or is cut off, the
#    list stays whole (deleting a file that is already gone is not an error). If the line ends with
#    an error, run it again until it ends without one and deleted-images.txt is gone.
docker compose exec -T api sh -c 'while read -r p; do rm -f "/app/media/$p" || echo "$p"; done' < deleted-images.txt > pending-images.tmp && mv pending-images.tmp deleted-images.txt && [ ! -s deleted-images.txt ] && rm deleted-images.txt
```

Then answer the request from the team email.

**Google Cloud console** (someone with access to the project; the CD does not do it):

1. *Search Console*: the property `https://perseida.duckdns.org:40431/` (URL prefix) is verified with the *HTML tag* method; the tag is already in `index.html`. Press *Verify* once the pages are deployed.
2. *Google Auth Platform → Branding*: app name `Perseida`, user support email and developer contact (the team email, `perseida.fib@gmail.com`), *Application home page* `https://perseida.duckdns.org:40431/`, *privacy policy* `…/privacy`, *terms of service* `…/terms`, authorised domain `perseida.duckdns.org` (already there). **No logo**: it triggers brand verification.
3. *Audience → Publish app*: the status changes to *In production*. With the `openid`, `email` and `profile` scopes Google does not ask for verification.
4. Sign in to the app with a Google account that is not a test user.

### Images of the posts (TG-96)

The API writes the images of the posts to the `media_data` volume (`/app/media/posts/`), and NPM serves them at `/media/posts/...` with the headers of `static.conf`. NPM accepts request bodies of up to 2000 MB (its `nginx.conf`); `security-headers.conf` lowers that to 6 MB (`client_max_body_size`: a 5 MB image plus its text), so a larger upload gets `413` from the proxy before reaching the API, with the same problem+json and code as the API's (`IMAGE_TOO_LARGE`). The /api/events location of `rate-limit.conf` repeats that `error_page`, because nginx drops the inherited ones in a location that has its own.

- The CD installs the new `security-headers.conf` and `rate-limit.conf` together (issue #819): the second one uses the 413 location of the first.
- **After the first deploy that brings it**, give the volume to the API user, once. The image creates `/app/media` for `appuser` (uid 1001) and a new volume takes that owner, but `perseida_media_data` already exists since TG-89 and may belong to root:

     ```bash
     cd /opt/perseida
     docker compose exec -u 0 api chown 1001:1001 /app/media
     docker compose exec api sh -c 'touch /app/media/.w && rm /app/media/.w'   # no error: the API can write
     ```

- **Check:** publish a post with an image from the app and open its `image_url`; a body over 6 MB answers `413` with `"code":"IMAGE_TOO_LARGE"`.
- **Test:** `bash infra/scripts/test-upload-size.sh` (needs Docker; the CI `proxy` job runs it).

### Admin panel (TG-77)

The CD builds the panel and puts it in the `admin_dist` volume; nothing is done by hand.

1. The `admin-bundle` job of `.github/workflows/cd.yml` runs `expo export --platform web` in `frontend/`, with `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: public variables (never secrets) from the GitHub `production` environment: the APK ones live in `android-release` and do not resolve here, so they must also be defined in `production`. `frontend/app.json` has `experiments.baseUrl: "/admin"`, so every file is requested under `/admin/`. If there is no `index.html`, or the files are not requested under `/admin/`, the job fails and **nothing is deployed**.
2. The `deploy` job, after `deploy.sh` and the proxy reload (if the panel fails, the proxy configuration has already been applied), sends the package over SSH to `install-admin-dist.sh`. It extracts it to a temporary folder of the volume and swaps the content in one go, in a one-off container with the same image as the proxy (the proxy mounts the volume read-only). The API and the proxy do not stop. A bad package (not a `.tar.gz`, or without `index.html`) is rejected with a clear message and the panel that was there stays.
3. Check it after a deploy: `curl -sI https://<host>/admin/` answers 200, and `curl -s https://<host>/admin/panel` returns the same `index.html` (the proxy falls back to it for the routes of the SPA).

Test: `bash infra/scripts/test-admin-dist.sh` (needs Docker; the CI runs it in the `proxy` job). It uses a test volume and never touches the production one.

### Local database of the web app (expo-sqlite, TG-66)

The app keeps a local SQLite database also on the web (React Native Web, the same bundle as the admin panel). `expo-sqlite` runs SQLite as WebAssembly in a worker and needs `SharedArrayBuffer`, so the page must be cross-origin isolated. The `location ^~ /admin/` block of `nginx-proxy-manager/static.conf` adds:

- `Cross-Origin-Embedder-Policy: credentialless` (next to the `Cross-Origin-Opener-Policy: same-origin` it already had). `credentialless`, not `require-corp`: third-party images without `Cross-Origin-Resource-Policy` (APOD, map tiles, Google avatars) still load, only without cookies. Safari does not support `credentialless`: there the page is not isolated.
- Google sign-in on the web is a full-page redirect, not a popup (TG-849): with COOP `same-origin`, a popup would lose `window.opener` on its way through accounts.google.com. Google comes back to `/admin/oauth/callback`, one more SPA route with the same headers.
- `'wasm-unsafe-eval'` in `script-src`: it lets the page compile WebAssembly; `eval()` stays blocked.
- `worker-src 'self' blob:`: on an isolated page Expo starts the expo-sqlite worker from a `blob:` URL, which `script-src` does not allow; without it the database never opens and no error shows. It only covers workers.
- A nested `location ~* \.wasm$` that serves `.wasm` files as `application/wasm`: the `mime.types` of the NPM image has no `wasm` and would send them as `application/octet-stream`. A `.wasm` that is not in the bundle is a 404.
- `frame-src https://www.youtube.com`: the only video host of the APOD page (TG-832). `apod.nasa.gov` is not allowed: it redirects to `science.nasa.gov`, which sends `X-Frame-Options: SAMEORIGIN` and cannot be framed. Firefox has no `credentialless` iframes, so on this isolated page it cannot show the YouTube player: the app shows a link that opens the video in a new tab (`ApodVideo.web.tsx`).

In development, `frontend/metro.config.js` sends the same two headers from the Metro server and bundles `.wasm` as an asset (Expo docs, expo-sqlite, *Web setup*).

**After the first deploy that brings it**, paste the new `static.conf` into *Advanced* again (replace the old copy, do not add a second one) and check:

```bash
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -i '^cross-origin'
# Cross-Origin-Opener-Policy: same-origin
# Cross-Origin-Embedder-Policy: credentialless
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "script-src [^;]*"
# script-src 'self' 'wasm-unsafe-eval'
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "worker-src [^;]*"
# worker-src 'self' blob:
curl -sI "https://perseida.duckdns.org:40431/admin/assets/<path of the .wasm in the bundle>" | grep -i '^content-type'
# Content-Type: application/wasm
```

The path of the `.wasm` is in the bundle (`find <bundle> -name '*.wasm'` after `expo export --platform web`). In the browser console of `/admin/`, `crossOriginIsolated` must be `true` (Chrome, Edge, Firefox).

Test: `bash infra/scripts/test-admin-headers.sh` (needs Docker; the CI runs it in the `proxy` job). It serves a test bundle with `static.conf` and the `mime.types` of the NPM image.

### Volumes

- `media_data` is shared: `api` writes user media to it, and NPM mounts it read-only at `/media`.
- `admin_dist` holds the built admin panel (TG-77), mounted read-only at `/admin`; the CD fills it (see «Admin panel»). Like `media_data`, it is a named volume: it survives `docker compose down` and redeploys, does not depend on where the repository is on the server, and NPM can only read it.

## Security headers

The API sends its own security headers (`nosniff`, a `Content-Security-Policy` of `default-src 'none'`, `X-Frame-Options`, `Referrer-Policy`, `no-store` on the authentication and user endpoints, and HSTS when the request arrives over HTTPS). TLS ends in nginx-proxy-manager, so the proxy adds HSTS and the policies of the two things the API does not serve: the admin panel (strict CSP: no inline script, no third-party script) and the user media (`sandbox` and `nosniff`, so an uploaded file can never run as a page). The ready-to-paste blocks, with the reasons, are in `nginx-proxy-manager/static.conf` (admin panel and media, inside their locations) and `nginx-proxy-manager/security-headers.conf` (HSTS for the API). Check them after each change with `curl -sI https://<host>/` and the browser console (a CSP violation is logged there).

## Team

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
