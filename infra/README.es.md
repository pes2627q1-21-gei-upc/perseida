# Perseida · Infraestructura

[English](README.md) | [Català](README.ca.md) | **Español**

> 🚧 **En construcción.** El proyecto está en fase de inception/primer sprint. El contenido siguiente describe el estado **previsto** según la documentación del proyecto y puede cambiar.

Configuración de Docker y de despliegue de **Perseida**, una aplicación multiplataforma de divulgación y seguimiento de fenómenos astronómicos (proyecto de PES, UPC-FIB). Define cómo se ejecuta todo el sistema en local y en producción.

## Visión general del despliegue

Todo se ejecuta en **un único servidor proporcionado por Virtech**, orquestado con **Docker Compose** (Kubernetes se descartó explícitamente: con un solo host físico solo añade overhead de control plane y el punto único de fallo sigue siendo el servidor).

```mermaid
flowchart TB
    PHONE[App Android] -- HTTPS / WSS: 443 local, 40431 prod --> NPM
    ADMIN[Navegador admin] -- HTTPS SPA + REST --> NPM
    subgraph VIRTECH[Servidor Virtech - Docker Compose]
        NPM[nginx-proxy-manager<br/>TLS, proxy_pass, media + SPA admin]
        API[api<br/>FastAPI: REST + WebSocket + APScheduler]
        MOD[moderation<br/>SingGuard + Falconsai<br/>perfil moderation, no en producción]
        REDIS[(redis 8<br/>caché + pub/sub)]
        PG[(postgres 18 + PostGIS)]
        VOL[(volumen media)]
        NPM -- proxy_pass --> API
        API -. worker de moderación asíncrona, apagado en producción .-> MOD
        API --> REDIS
        API --> PG
        API --- VOL
        NPM --- VOL
    end
    API --> NASA[NASA Open APIs]
    API --> OTHER[APIs de meteo / contaminación lumínica]
    API --> FCM[Firebase Cloud Messaging]
    PHONE -- OAuth2 + PKCE --> GOOGLE[Google Identity]
    API -- JWKS --> GOOGLE
    GHA[GitHub Actions] -- push imagen --> GHCR[GHCR]
    GHA -- SSH: render .env + compose up --> VIRTECH
    VIRTECH -- pull imagen --> GHCR
```

## Servicios (Docker Compose)

| Servicio | Rol |
|---|---|
| `nginx-proxy-manager` | Punto de entrada único: HTTPS/TLS (certificados gestionados), proxy hacia la API, upgrade de WebSocket, sirve los ficheros multimedia de los usuarios desde el volumen compartido y el bundle estático del panel de administración. |
| `api` | Imagen del backend `perseida-api:<git-sha>`. Un solo proceso: REST + WebSocket + APScheduler. Ejecuta las migraciones de Alembic en el entrypoint antes de arrancar. |
| `postgres` | PostgreSQL 18 + PostGIS, volumen `pgdata` (fuente de verdad). |
| `redis` | Redis 8, caché con TTL y pub/sub. Nada esencial vive solo aquí. |
| `moderation` | Servicio local de moderación: reglas de spam + SingGuard-0.8b (texto) y Falconsai (imágenes). Con el perfil `moderation`; producción no lo arranca (véase más abajo). |

### Servicio de moderación

- **Modelos:** el texto pasa por unas reglas de spam y después por SingGuard-0.8b; las imágenes, por `Falconsai/nsfw_image_detection`. Todo se ejecuta en local y en ejecución no se descarga nada.
- **Límites:** `cpus: "1.0"`, `mem_limit: 2300m`, con healthcheck en `/health`.
- **Red:** solo en la red `internal`, sin puertos publicados. `api` no depende de él para arrancar.
- **Perfil:** `moderation`. Sin activarlo el servicio no arranca, y **producción no lo arranca**.
- **Imagen:** `perseida-moderation:latest` se construye en local y no se publica en ningún registro.
- **Estado:** el backend tiene un cliente, pero ninguna funcionalidad lo usa todavía.

Comandos, contrato, versiones y licencias: [README del servicio](moderation/README.md) (en catalán). Decisión: [ADR-0041](../obsidian_vault/decisions/0041-moderacio-local-asincrona-amb-singguard-i-falconsai.md).

## CI/CD (GitHub Actions)

- **CI** en cada PR hacia `develop`/`main`, con filtros por ruta y caché de dependencias `uv`/`pnpm`: formato, linters y tipos → tests con cobertura → SonarQube Cloud → Quality Gate. Obligatorio para fusionar.
- **CD** en cada push a `main` (fusión de release o hotfix):
  1. Construye la imagen del backend (el job `image` reutiliza `backend-docker.yml`), la etiqueta con el `git-sha` (`sha-<7 caracteres>`) y la sube a **GHCR**, aunque no haya cambiado ningún fichero del backend.
  2. Se conecta al servidor de Virtech por **SSH**, copia `docker-compose.yml`, `deploy.sh` y `backup-db.sh`, renderiza el `.env` desde los secretos y variables de GitHub (`chmod 600`) y ejecuta `deploy.sh`: descarga la imagen, hace `docker compose up` y comprueba el healthcheck con un tiempo de espera.
  3. Si el healthcheck falla, hace rollback automático a la versión anterior y el job termina en error.
  4. Publica el **APK** del frontend en una release de GitHub.
- Versionado: SemVer a partir de `0.1.0`, una release por sprint, automatizado por el pipeline.
- Rollback: automático cuando falla el healthcheck, manual con `deploy.sh --rollback <tag>` (véase *Despliegue en producción (CD)* más abajo).
- El repositorio también contiene una automatización que desbloquea US, tareas e issues de Taiga (`.github/workflows/taiga-unblock.yml`, cada 15 minutos): desmarca el elemento cuando todos los `#N` de su nota de bloqueo (`Bloquejada per: #31, #33`) están cerrados. Formato y detalle en `obsidian_vault/convencions/definition-of-done.md`.

## GHCR — Permisos y visibilidad del paquete

La imagen del backend se publica en **GitHub Container Registry** (`ghcr.io`) bajo el namespace de la organización:

```
ghcr.io/pes2627q1-21-gei-upc/perseida-api:<tag>
```

### Permisos automáticos (GITHUB_TOKEN)

El workflow de CI/CD utiliza el token nativo `GITHUB_TOKEN` — sin necesidad de PAT ni secretos manuales:

| Ámbito | Motivo |
|---|---|
| `contents: read` | Clonar el repositorio en el runner |
| `packages: write` | Publicar la imagen en GHCR y actualizar sus metadatos |

GitHub reduce automáticamente los permisos de `packages` a `read` en pull requests provenientes de forks externos por seguridad.

### Descargar y ejecutar la imagen (docker pull y run)

Para descargar la imagen desde GHCR:

```bash
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:latest
# o por tag de commit o rama:
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:sha-a1b2c3d
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:develop
```

Para arrancar el contenedor de la API de forma independiente (fuera de Docker Compose), es necesario inyectar las variables de entorno requeridas por el backend:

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

### Variables de entorno del backend

El servicio FastAPI (`perseida-api`) utiliza las siguientes variables de entorno para su conexión y configuración:

| Variable | Requerida | Descripción | Ejemplo |
|---|---|---|---|
| `POSTGRES_DB` | Sí | Nombre de la base de datos PostgreSQL | `perseida` |
| `POSTGRES_USER` | Sí | Usuario de la base de datos | `perseida` |
| `POSTGRES_PASSWORD` | Sí | Contraseña de la base de datos | `secret` |
| `POSTGRES_HOST` | Sí | Host o nombre de servicio de PostgreSQL | `postgres` o `localhost` |
| `POSTGRES_PORT` | Sí | Puerto de PostgreSQL | `5432` |
| `REDIS_HOST` | No | Host o nombre de servicio de Redis | `cache` o `localhost` |
| `REDIS_PORT` | No | Puerto del servicio Redis | `6379` |
| `APP_ENV` | No | Entorno de ejecución (`local`, `production`) | `production` |
| `API_IMAGE_TAG` | No | Etiqueta o SHA de commit de la imagen en GHCR (usado para rollbacks) | `latest` o `sha-a1b2c3d` |
| `GOOGLE_CLIENT_IDS` | Sí | Audiencias aceptadas de los tokens de identidad de Google: clientes OAuth (web, Android, iOS), separados por comas | `1234-web.apps.googleusercontent.com,5678-ios.apps.googleusercontent.com` |
| `JWT_SECRET` | Sí | Secreto para firmas JWT de sesión (al menos 32 caracteres) | `<salida de openssl rand -hex 32>` |
| `NASA_API_KEY` | Sí | Clave de la API de la NASA para el APOD (la API no arranca sin ella); en local vale `DEMO_KEY`, con límite de peticiones | `<clave de https://api.nasa.gov>` |
| `ACCESS_TOKEN_MINUTES` | No | Tiempo de expiración de los access tokens en minutos (por defecto: 15) | `15` |
| `REFRESH_TOKEN_DAYS` | No | Tiempo de expiración de los refresh tokens en días (por defecto: 30) | `30` |
| `CORS_ALLOWED_ORIGINS` | No | Orígenes del navegador que admite CORS, separados por comas (por defecto: `https://perseida.duckdns.org:40431`, `https://perseida.duckdns.org` y los puertos locales de Expo y de la API `8081`, `19006` y `8000` en `localhost`/`127.0.0.1`). Si se define, sustituye los por defecto | `https://perseida.duckdns.org:40431,http://localhost:8081` |
| `CORS_ALLOWED_ORIGIN_REGEX` | No | Orígenes adicionales que admite CORS, como expresión regular (por defecto: ninguno) | `http://localhost:\d+` |

### Configuración inicial: hacer el paquete público (una sola vez, manual)

Cuando la imagen se sube por primera vez, GitHub crea el paquete como **privado** por defecto. Para un proyecto académico abierto, se recomienda cambiarlo a **público** a través de la interfaz web de GitHub:

1. Ve al repositorio en GitHub: `https://github.com/pes2627q1-21-gei-upc/perseida`.
2. Haz clic en **Packages** (en la barra lateral derecha) → `perseida-api`.
3. Haz clic en **Package settings** (en la barra lateral de configuración del paquete).
4. En la sección **Danger Zone**, haz clic en **Change visibility** y selecciona **Public**.

### Vinculación del paquete al repositorio

En el primer push, GitHub vincula el paquete al repositorio mediante la etiqueta `org.opencontainers.image.source`, que `docker/metadata-action` fija automáticamente a la URL del repositorio. `github.repository_owner` solo decide qué cuenta es propietaria del paquete.

## Despliegue en producción (CD)

`.github/workflows/cd.yml` se ejecuta en cada push a `main` (y a mano desde `main`). Un push o PR a `develop` o a una rama `feature/*` no lo dispara nunca. Jobs, en orden: `verify-config` (comprueba todos los secretos y variables, antes de tocar el servidor) → `image` (construye y sube a GHCR) → `deploy` (entorno `production`).

> **Ningún secreto entra nunca en el repositorio.** Los secretos y variables viven solo en GitHub (**Settings → Secrets and variables → Actions**); este README lista sus *nombres*, nunca sus valores. El `.env` se genera en el servidor y está ignorado por git. Créalos como secretos y variables **de repositorio**, no como secretos del entorno `production`: `verify-config` no usa ese entorno y los daría por ausentes.

### Secretos y variables requeridos

`verify-config` lista todos los nombres que faltan y falla antes de tocar el servidor. Los nombres salen de `infra/.env.example` (menos los de abajo que se definen en otro sitio) más los `SSH_*`. Los nombres marcados como Secreto deben ser secretos: `verify-config` también falla si alguno existe solo como variable, porque una variable se ve sin enmascarar en los logs públicos. El resto pueden ser una cosa u otra. Los valores no pueden llevar saltos de línea ni comillas simples.

| Nombre | Tipo | Qué es |
|---|---|---|
| `SSH_HOST` | Secreto | Host al que se conecta el runner (el nombre público del NAT de la VM de Virtech) |
| `SSH_PORT` | Secreto | Puerto SSH (ahora el puerto NAT que llega al `8089` de la VM) |
| `SSH_USER` | Secreto | Usuario SSH de la VM |
| `SSH_PRIVATE_KEY` | Secreto | Parte privada de la clave de despliegue dedicada (ed25519) |
| `SSH_KNOWN_HOSTS` | Secreto | Línea(s) de la clave del servidor, p. ej. de `ssh-keyscan -p <puerto> <host>`; la conexión nunca desactiva la verificación de la clave |
| `POSTGRES_PASSWORD` | Secreto | Contraseña de la base de datos de producción (aleatoria, solo para producción) |
| `POSTGRES_DB`, `POSTGRES_USER` | Secreto | Nombre y usuario de la base de datos de producción |
| `JWT_SECRET` | Secreto | Clave de los JWT de sesión, como mínimo 32 caracteres (`openssl rand -hex 32`) |
| `NASA_API_KEY` | Secreto | Clave de la API de la NASA para el APOD (<https://api.nasa.gov>) |
| `SPOTWISE_API_TOKEN` | Secreto | Token del servicio de espacios de Spotwise para los puntos de encuentro (TG-352); Spotwise lo pasa por privado |
| `SPOTWISE_URL` | Variable (opcional) | URL base de Spotwise. En producción, la dirección privada `http://172.16.4.42:8080`: el puerto NAT público `:40420` no es alcanzable desde dentro del servidor. Sin ella, la app usa su URL por defecto |
| `FCM_CREDENTIALS_JSON` | Secreto | JSON de la cuenta de servicio de Firebase, en una sola línea, para enviar notificaciones push (TG-73); el CD (`verify-config`) lo exige; la API sola arranca sin él, con el push desactivado |
| `POSTGRES_PORT` | Variable | Puerto de la base de datos |
| `BACKUP_KEEP` | Variable | Copias de la base de datos que se conservan antes de borrar la más antigua (entero >= 1, `5`); véase *Copias de seguridad de la base de datos* |
| `POSTGRES_HOST` | Variable | `postgres` (alias de red del servicio de base de datos) |
| `REDIS_HOST` | Variable | `redis` (alias de red del servicio de caché) |
| `REDIS_PORT`, `CACHE_DEFAULT_TTL_SECONDS` | Variable | Puerto de Redis y TTL por defecto de la caché |
| `SCHEDULER_ENABLED`, `SCHEDULER_TIMEZONE` | Variable | Interruptor del planificador y zona horaria IANA |
| `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` | Variable | Segundos entre ejecuciones de la tarea de recordatorios de eventos (`300`) |
| `APP_ENV` | Variable | `production` |
| `GOOGLE_CLIENT_IDS` | Variable | Client ids OAuth (web, Android, iOS), separados por comas; valores públicos |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | Variable | Duraciones de la sesión (`15` y `30`) |
| `HTTP_PORT`, `HTTPS_PORT` | Variable | Puertos que publica nginx-proxy-manager en la VM (`8080` y `8081`; solo el `8080`–`8088` es accesible desde fuera) |

No se definen en GitHub: `API_IMAGE_TAG` (`deploy.sh` pone la imagen del commit), `BACKUP_DIR` (opcional; por defecto `~/perseida/backups`, véase *Copias de seguridad de la base de datos*), `NPM_ADMIN_PORT` (por defecto `81`, solo en `127.0.0.1`), `PORT` (solo desarrollo local) y `GITHUB_TOKEN` (automático).

Requisitos del servidor: Docker Engine con Compose 2.22 o superior (`pull --policy`), `flock` (de `util-linux`), el usuario SSH en el grupo `docker` y `/opt/perseida` con permiso de escritura para ese usuario.

### Cómo se genera el `.env`

`infra/scripts/render_env.py` lo construye con los secretos y variables de la ejecución:

1. `check` falla, indicando cuáles faltan, si algún nombre de `infra/.env.example` (o algún `SSH_*`) no tiene secreto ni variable.
2. `mask` registra cada valor secreto con `::add-mask::`, de modo que en los logs sale como `***`.
3. `render` escribe líneas `NOMBRE='valor'` por la salida estándar. El runner las pasa por SSH a un fichero temporal del servidor creado con `umask 077`; se comprueba que no esté vacío, se le pone `chmod 600` y se mueve a `/opt/perseida/.env` de golpe, así un render fallido nunca pisa un buen `.env`. El `.env` nunca toca el disco del runner, el repositorio ni los logs.

El servidor descarga la imagen de GHCR con el `GITHUB_TOKEN` temporal del job (`docker login` por stdin y `docker logout` al final), de modo que el paquete puede seguir siendo privado.

`BACKUP_KEEP` se renderiza en el `.env` como cualquier otra variable; `BACKUP_DIR` es opcional (`ENV_OPTIONAL` en `cd.yml`): solo se renderiza si existe una variable de GitHub con una ruta absoluta, porque GitHub no admite variables vacías. `deploy.sh` solo lee esos dos nombres del `.env`, nunca los secretos.

### Rollback automático

`deploy.sh <tag>` descarga la imagen si falta, hace una copia de la base de datos si hay migraciones pendientes (véase *Copias de seguridad de la base de datos*), ejecuta `docker compose up -d` y espera hasta `HEALTH_TIMEOUT` segundos (120 por defecto) a que `GET /api/health` responda 200 con `status: ok` (el propio Compose puede rendirse antes, cuando se rinde el healthcheck del contenedor, unos 65 s con la configuración actual; el resultado es el mismo). Cuando lo hace, el tag se guarda en `/opt/perseida/.deployed-tag`. Cuando no:

1. Se detiene la API.
2. **Sonda:** se arranca la imagen anterior (el tag de `.deployed-tag`) **sin migraciones** y con el mismo `.env`, en un contenedor temporal.
   - Si no responde, la causa es la configuración o la infraestructura, no el código nuevo: **no se deshace nada** (los datos se conservan), la API queda parada y el job falla diciéndote que corrijas el secreto o la variable y vuelvas a ejecutar el CD.
   - Si responde, la causa es el código nuevo o sus migraciones y el rollback continúa.
   - Aunque responda, si los nombres de variable del `.env` difieren de los del último despliegue bueno (`.deployed-env`, solo nombres), tampoco se deshace nada: una variable nueva que falta o es errónea hace fallar la versión nueva pero no la sonda. La API queda parada y el job falla diciendo que revises los secretos y las variables. Sin `.deployed-env` (primer despliegue tras esta comprobación) se considera que han cambiado, que es el caso seguro.
3. Primero se hace una copia de la base de datos (véase *Copias de seguridad de la base de datos*); si falla, no se deshace nada y la API queda parada. Después se deshacen las migraciones de Alembic hasta la revisión de la imagen anterior (`alembic downgrade`, ejecutado con la imagen nueva, que es la que tiene las migraciones nuevas).
4. Se arranca la imagen anterior con normalidad y se vuelve a comprobar el healthcheck.
5. El job **siempre termina en error**, aunque el rollback haya funcionado.

La sonda corre en un contenedor temporal llamado `perseida-probe`, con el planificador desactivado (`SCHEDULER_ENABLED=false`), y espera hasta `PROBE_TIMEOUT` segundos (60 por defecto); termina antes si el contenedor sale. Si la sonda ni siquiera se puede crear (por ejemplo, la imagen anterior ya no está en el servidor y no se puede descargar), tampoco se deshace nada y el job falla diciéndolo. Un bloqueo (`/opt/perseida/.deploy.lock`, con `flock`) evita que un `--rollback` manual coincida con un despliegue; sin `flock` el script solo avisa y continúa. Antes de arrancar una versión nueva, el script guarda su tag en `.attempted-tag`; se borra cuando un despliegue o un rollback terminan bien. Si el CD deja la API parada sin deshacer nada (configuración, sonda que no se puede crear o nombres de variable cambiados), el esquema puede ser más nuevo que `.deployed-tag`, porque la imagen nueva ya ha aplicado sus migraciones. Tienes dos salidas: corregir el secreto o la variable y volver a ejecutar el CD, o volver a la versión anterior con `./deploy.sh --rollback <tag-anterior>`, que deshace las migraciones con la imagen de `.attempted-tag` (la que las conoce) y, por tanto, borra sus datos.

El rollback restaura la imagen y el esquema de la base de datos, **no el `.env`**: ya se ha reescrito con los secretos y variables actuales (por tanto, el primer despliegue tras pasar `GOOGLE_CLIENT_ID` a `GOOGLE_CLIENT_IDS` tampoco puede hacer rollback a una imagen anterior a ese cambio). Si un despliegue falla por un valor erróneo (por ejemplo una clave), la sonda lo detecta, porque la imagen anterior falla igual: no se deshace nada; hay que corregir el secreto o la variable y volver a ejecutar el CD. El healthcheck comprueba PostgreSQL (`SELECT 1`) y Redis (`PING`) con un límite de 2 s cada uno (TG-49): si PostgreSQL está caído, `status` es `down`, así que, a partir del despliegue siguiente al que lleva TG-49 (la sonda arranca la imagen anterior), una base de datos caída también hace fallar la sonda y no se deshace nada; Redis caído solo marca `components.redis` como `down`, porque solo es caché. El primer despliegue no tiene versión anterior, así que solo falla. Los logs de los contenedores no se muestran en el workflow (son públicos); se leen en el servidor con `docker compose logs api`.

### Rollback manual a una versión concreta

```bash
ssh -p <puerto> <usuario>@<host>
cd /opt/perseida
cat .deployed-tag                                          # versión que corre ahora
docker images ghcr.io/pes2627q1-21-gei-upc/perseida-api    # versiones que aún están en el servidor
./deploy.sh --rollback sha-a1b2c3d
```

Si la imagen de destino ya no está en el servidor, hay que hacer antes `docker login ghcr.io -u <usuario-github>` con un token con `read:packages`. El script deshace las migraciones hasta la revisión de esa versión con la imagen del último intento fallido (`.attempted-tag`) si lo hay, y si no con la de `.deployed-tag`; la arranca, comprueba el healthcheck, actualiza `.deployed-tag` y borra `.attempted-tag`.

> **Aviso sobre los datos:** deshacer una migración elimina las tablas y columnas que había creado, con sus datos. Antes del downgrade, el script hace una copia de la base de datos (véase *Copias de seguridad de la base de datos*) y, si falla, no deshace nada; restaurar esa copia es manual y los datos escritos después se pierden. Volver a una versión muy antigua solo debe hacerse sabiéndolo.

### Copias de seguridad de la base de datos

Antes de que la imagen nueva migre la base de datos, y antes de cualquier `alembic downgrade`, `deploy.sh` ejecuta `infra/scripts/backup-db.sh` (el CD lo copia a `/opt/perseida/` junto a `deploy.sh`), que hace un `pg_dump -Fc` de la base de datos de producción dentro del contenedor `db`. Decisión y alternativas descartadas: [ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md).

- **Dónde:** `~/perseida/backups/` del usuario del despliegue, o el directorio de `BACKUP_DIR`; debe estar fuera del volumen `perseida_pgdata`. El directorio se crea con modo 700 y los ficheros con 600.
- **Nombre:** `perseida-<UTC AAAAMMDDTHHMMSSZ>-<git-sha sin el prefijo sha->[-<revisión de Alembic>].dump`. La revisión es la que tenía la base de datos cuando se hizo la copia.
- **Verificación:** el dump se escribe en un fichero temporal, no debe estar vacío y `pg_restore --list` debe poder leerlo; solo entonces toma el nombre definitivo.
- **Rotación:** se conservan las `BACKUP_KEEP` más recientes (5 por defecto) y se borran las demás, solo después de una copia buena.
- **Cuándo se hace:**
  - Antes de arrancar una versión nueva, **solo si hay migraciones pendientes**: la revisión actual de la base de datos (`alembic_version`) es distinta del `head` de la imagen nueva. Si no se puede saber el `head`, la copia se hace igualmente.
  - **Siempre antes de un `alembic downgrade`**: el rollback automático y `deploy.sh --rollback`. Si la copia falla, el downgrade no se ejecuta; en el rollback manual la API no se toca (la copia se hace antes de pararla) y en el automático ya estaba parada y sigue así.
- **Cuándo se omite (con un aviso):** si no hay ningún contenedor `db` o la tabla `alembic_version` no existe (base de datos vacía, el primer despliegue). Si el contenedor `db` **existe pero está parado**, o la revisión **no se puede leer** (psql falla: conexión, recuperación, autenticación), no es una base de datos vacía: la copia falla (arranca `db` y vuelve a ejecutar el despliegue).
- **Si falla** (no se puede leer la revisión, `pg_dump` sale con error, el fichero está vacío, la verificación falla o no hay espacio): el despliegue se detiene **antes de arrancar la imagen nueva**; no se aplica ninguna migración, no se toca `.deployed-tag` y el job falla. Las copias anteriores se conservan.
- **Variables:** `BACKUP_KEEP` es una variable de GitHub (`5`) que se renderiza en el `.env`. `BACKUP_DIR` es opcional: crea una variable de GitHub `BACKUP_DIR` con una **ruta absoluta** (la `~` no se expande) y el CD la renderiza en el `.env` en cada despliegue; sin ella (GitHub no admite variables vacías) el script usa el directorio por defecto. No edites el `.env` del servidor a mano: cada despliegue lo reescribe. `deploy.sh` solo lee esos dos nombres del `.env`. El script nunca imprime contraseñas ni contenido de la base de datos: los logs del workflow son públicos.

Las copias están en la misma VM: no protegen contra la pérdida del servidor ni de su disco. La restauración es manual (sección siguiente).

### Restaurar una copia de seguridad

> **Esto es manual, nunca automático, y destructivo.** Nada restaura una copia por su cuenta. Se hace a mano en el servidor, sobre la base de datos de producción, que se borra y se vuelve a crear **vacía** antes de restaurar: todo lo escrito después de la copia se pierde. Hazlo solo cuando sepas qué copia quieres.

Las copias son ficheros `pg_dump -Fc` en `~/perseida/backups` (o `BACKUP_DIR`), con el nombre `perseida-<UTC>-<git-sha>-<revisión>.dump`: fecha, versión desplegada y revisión de Alembic del esquema. La restauración se ha probado en local con Docker Compose (dump leído del host por entrada estándar, `pg_restore` en el contenedor `db`): mismas tablas, mismo número de filas y datos PostGIS intactos.

1. **Conéctate y elige la copia** (`ls`), anotando la revisión de su nombre.
2. **Para la API**, para que nada escriba mientras se cambia la base de datos.
3. **Vuelve a crear la base de datos vacía** (`dropdb --force` y `createdb`). Las credenciales salen del entorno del contenedor `db` (`$POSTGRES_USER`, `$POSTGRES_DB`): no las escribas nunca.
4. **Restaura** con `pg_restore --no-owner`, pasando el dump por entrada estándar.
5. **Verifica:** la revisión que imprime `psql` debe ser la del nombre del fichero (mira también tablas y filas si puedes).
6. **Arranca la API con una imagen concreta y comprueba el healthcheck:** `API_IMAGE_TAG=<tag> docker compose up -d api`, con un tag cuya revisión de Alembic sea igual o posterior a la del dump (el nombre del fichero lleva el git-sha, así que `sha-<git-sha>` es la imagen que se desplegaba, y la revisión). Sin `API_IMAGE_TAG`, Compose usa `latest`. El entrypoint ejecuta `alembic upgrade` al arrancar: con una imagen más nueva que la revisión del dump, actualiza el esquema restaurado; con una más antigua **falla**, así que no uses nunca una imagen anterior a la revisión del dump. **No** uses `deploy.sh --rollback` para restaurar: deshace migraciones. Después, `docker compose ps api` debe acabar en `healthy` (el check del propio contenedor, el mismo que `GET /api/health`).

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

Para inspeccionar una copia sin tocar producción, restáurala en otra base de datos (`createdb ... perseida_restore`, y el mismo `pg_restore` con `-d perseida_restore`) y compara.

### Acceso SSH del equipo

La VM solo acepta claves (el acceso por contraseña está desactivado). Quien ya tiene acceso añade la clave **pública** de un compañero con `infra/scripts/add-team-key.sh`: pide un nombre y la clave pública, rechaza claves privadas y claves RSA de menos de 3072 bits y la añade a `authorized_keys` sin duplicar. La clave de despliegue (`SSH_PRIVATE_KEY`) es independiente de las claves personales.

## Notificaciones push (Firebase, TG-73)

La API envía las notificaciones push con Firebase Cloud Messaging (FCM). Configuración manual, una sola vez (no está automatizada):

1. En la [consola de Firebase](https://console.firebase.google.com) crea un proyecto y añade una app **Android** con el paquete `app.perseida`.
2. Descarga `google-services.json` de los ajustes de la app. Solo hace falta para compilar la app Android (`android.googleServicesFile` en `frontend/app.json`); **no hagas nunca commit de él** (está en `.gitignore`).
3. En *Configuración del proyecto > Cuentas de servicio* genera una clave privada nueva (un fichero JSON). Pásala a una sola línea (p. ej. `jq -c . clave.json`) y guárdala como secreto de GitHub `FCM_CREDENTIALS_JSON`. No hagas nunca commit de ella, no la pegues en un chat ni la escribas en el vault.
4. El `verify-config` de `cd.yml` exige el secreto; `FCM_CREDENTIALS_JSON` está en `ENV_SECRET_ONLY`, así que solo puede ser un secreto, nunca una variable.

Sin el secreto (en local y en la CI) la API arranca igualmente con el push desactivado y lo registra una vez.

## App Android (APK)

El workflow `.github/workflows/android-release.yml` compila, firma y publica el APK ([ADR-0029](../obsidian_vault/decisions/0029-apk-android-a-github-releases-amb-obtainium.md)).

**Configuración de GitHub**, en el environment `android-release` (restringido a `main` y a los tags `v*.*.*`):

| Tipo | Nombre |
|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_RELEASE_CERT_SHA1`, `GOOGLE_SERVICES_JSON_BASE64` |
| Variable | `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` |

**Crear una release:** después de fusionar la rama `release/*` en `main`, ejecuta `git tag vX.Y.Z <commit de main>` y `git push origin vX.Y.Z`.

**Probar sin publicar:** solo desde `main`, porque el environment `android-release` rechaza cualquier otra rama. Actions → Android release → Run workflow, con `main` seleccionada, una versión como `0.1.0-test` y `publish` desactivado. El APK queda como artifact.

**Si se pierde la keystore:** las versiones nuevas no podrán instalarse encima de las antiguas. Hay que generar una nueva, registrar su SHA-1 en el cliente OAuth de Android de Google Cloud, actualizar los secrets y pedir a todos que reinstalen la app.

## Configuración y secretos

- Los secretos y variables viven en **Secrets and variables** de GitHub; el job de CD genera el `.env` en el servidor. El `.env` **nunca** se versiona; un `.env.example` sin valores hace de plantilla.
- Versiones fijadas: PostgreSQL 18 (+ PostGIS), Redis 8 y los modelos de moderación (revisiones en el [README del servicio](moderation/README.md)).
- Solo dos entornos: **local** (el mismo Docker Compose) y **producción** (Virtech). Sin staging.

## Estructura prevista

```
infra/
├── docker-compose.yml          # definiciones base de los servicios y despliegue en producción
├── docker-compose.override.yml # override para desarrollo local (bind mount, puertos dev)
├── .env.example
├── nginx-proxy-manager/        # configuración del proxy
├── moderation/                 # servicio de moderación: código, tests y Dockerfile
└── scripts/
    ├── deploy.sh                # se ejecuta en el servidor: pull, copia, up, healthcheck, rollback
    ├── backup-db.sh             # se ejecuta en el servidor: pg_dump -Fc antes de migrar, con rotación
    ├── render_env.py            # CD: comprueba secretos/variables y renderiza el .env
    ├── add-team-key.sh          # añade la clave SSH pública de un compañero a la VM
    └── test-backend-docker.sh   # validación local y smoke test de perseida-api
```

> **Estructura de Compose:** Se utiliza `docker-compose.override.yml` para desarrollo local (que Docker Compose fusiona automáticamente) para que en producción se ejecute exclusivamente `docker-compose.yml` (con imágenes de GHCR y sin puertos internos expuestos), evitando duplicar definiciones de servicios.

## Validación y pruebas locales (imagen Docker del backend)

Para validar la construcción de la imagen, la seguridad del contenedor y el estado funcional en local antes de subir cambios:

```bash
# Suite completa: Hadolint + actionlint + build + seguridad + smoke test
./infra/scripts/test-backend-docker.sh

# O reutilizando una imagen ya construida (ej. perseida-api:local)
./infra/scripts/test-backend-docker.sh --image=perseida-api:local --skip-build
```

## Ejecutar en local

```bash
cd infra
cp .env.example .env          # rellena valores locales, nunca hagas commit del .env
docker compose up -d --build  # arranca db, cache, api y reverse-proxy
docker compose ps             # comprueba que estén en estado healthy
docker compose logs -f api    # sigue los logs de la API con recarga en caliente
docker compose down           # detiene los contenedores preservando los volúmenes de datos
```

### Servicio de fotos E2E (TG-924)

El Compose E2E usa su propio volumen desechable `e2e_media`: un servicio puntual `media-init` asigna el volumen vacío al uid `1001` de la API, que escribe en `/app/media`; el gateway monta el volumen en solo lectura en `/media` y sirve `/media/...`, como el proxy de producción. Nunca usa el volumen de producción `media_data`. Arranca el entorno a través del gateway:

```bash
docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
bash infra/scripts/test-e2e-media.sh
docker compose -f infra/docker-compose.e2e.yml ps
curl -i http://127.0.0.1:8000/api/health
# Usa la ruta image_url que devuelve la API:
curl -i http://127.0.0.1:8000/media/posts/<uuid>.jpg
```

La prueba de integración escribe un archivo de control con la API, comprueba que Nginx lo sirve y verifica que el montaje del gateway es de solo lectura. CI la ejecuta con los servicios E2E reales.

Si la API acepta una publicación pero el gateway no sirve `/media/`, la publicación y la foto siguen en la base de datos y el volumen E2E; al restaurar la ruta, la misma foto vuelve a estar disponible sin republicar. Si se detiene el gateway también se pierde el acceso a la API en este Compose, así que para una prueba negativa desactiva solo la ruta estática de media y deja activo el proxy de la API. Al terminar, elimina los contenedores y volúmenes desechables E2E:

```bash
docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans
```

Para un Android conectado por USB, usa `adb reverse tcp:8000 tcp:8000` y compila la app E2E con `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`; los pasos completos para el Pixel están en [la guía E2E](../obsidian_vault/guies/proves-e2e.md).

## Limitaciones conocidas (asumidas en un proyecto académico)

Sin escalado horizontal; el servidor es un punto único de fallo. Las únicas copias son las que hace el CD antes de migrar o de deshacer migraciones ([ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md)), en la misma VM: no hay copias periódicas ni fuera del servidor.

## Relacionado

[Backend](../backend/README.es.md) · [Frontend](../frontend/README.es.md) · [Obsidian vault](../obsidian_vault/README.es.md)

## nginx-proxy-manager

nginx-proxy-manager (NPM) guarda los *proxy hosts* y los certificados en su propia base de datos (el volumen `npm_data`), así que no se pueden versionar: estos pasos sirven para recrearlos. La configuración avanzada de nginx sí se versiona, en `nginx-proxy-manager/`.

Un solo *proxy host* lo sirve todo desde el mismo origen:

| Ruta | Quién la sirve |
|---|---|
| `/api/...` | `api:8000` (API REST; comprobación de salud en `/api/health`) |
| `/api/ws` | `api:8000` con el upgrade de WebSocket (chat, TG-63) |
| `/api/events` y `/api/events/` | `api:8000` con un límite de peticiones compartido (endpoints públicos para Spotwise, TG-351, TG-643) |
| `/media/` | El propio NPM, desde el volumen `media_data` (multimedia de los usuarios) |
| `/admin/` | El propio NPM, desde el volumen `admin_dist` (SPA del panel de administración) |
| `/`, `/privacy`, `/terms` | El propio NPM, desde `nginx-proxy-manager/public` (páginas públicas para Google Auth Platform, TG-343) |

### Puertos y panel

| | Local | Producción (Virtech) |
|---|---|---|
| HTTP / HTTPS | `80` / `443` | `HTTP_PORT=8080` / `HTTPS_PORT=8081`, accesibles desde fuera como `40430` / `40431` por el NAT de la UPC |
| URL pública | `https://perseida.localhost` | `https://perseida.duckdns.org:40431` |
| Panel (puerto `81`) | `http://127.0.0.1:81` | Túnel SSH: `ssh -L 8181:localhost:81 -p <SSH_PORT> <SSH_USER>@<SSH_HOST>` y después `http://localhost:8181` |

El panel solo escucha en `127.0.0.1`, nunca desde fuera. La primera vez que entres, cambia el correo y la contraseña de administrador por defecto; la contraseña no se escribe nunca en el repositorio. Las variables de puertos están en [Despliegue en producción (CD)](#despliegue-en-producción-cd); esta configuración no añade ninguna nueva.

> En producción, *Force SSL* redirige `http://…:40430` a `https://…` por el puerto 443, que el NAT no abre. Usa directamente la URL HTTPS con el puerto `40431`.

### Certificado

- **Producción:** *SSL Certificates → Add SSL Certificate → Let's Encrypt*, dominio `perseida.duckdns.org`, *Use a DNS Challenge*, proveedor *DuckDNS*, credenciales `dns_duckdns_token=<token>`. El token solo se escribe en el panel, nunca en el repositorio, en Taiga ni en GitHub. Hace falta el reto DNS porque Let's Encrypt no llega al puerto 80 a través del NAT. Es la tarea #326 de TG-89 en Taiga.
- **Local:** NPM no puede crear un certificado autofirmado. Genera uno fuera del repositorio y súbelo como *Custom*:

  ```bash
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=perseida.localhost" -addext "subjectAltName=DNS:perseida.localhost" -keyout perseida.localhost.key -out perseida.localhost.crt
  ```

### Proxy host

*Hosts → Proxy Hosts → Add Proxy Host*:

1. **Details:** dominio `perseida.duckdns.org` (en local, `perseida.localhost`; no `localhost`, que NPM ya se reserva en el puerto 443 y rechaza el *handshake* TLS), esquema `http`, *forward hostname* `api`, *forward port* `8000`. Activa *Block Common Exploits* y *Websockets Support*; deja *Cache Assets* desactivado.
2. **SSL:** el certificado de antes, con *Force SSL* y *HTTP/2 Support*. Deja desactivada la opción *HSTS* de NPM, porque ya la envía `security-headers.conf`.
3. **Advanced:** déjala vacía. `nginx-proxy-manager/security-headers.conf`, `static.conf`, `websocket.conf` y `rate-limit.conf` los instala el CD (issue #819): `infra/scripts/install-npm-advanced.sh` los une, en ese orden, en `/data/nginx/custom/server_proxy.conf`, que NPM incluye al final del `server` de cada proxy host. Antes hace `nginx -t`: si nginx los rechaza, vuelve a poner la versión anterior, no recarga y el paso del CD falla con el motivo, de modo que el proxy sigue sirviendo lo que tenía. En local, después de crear el host: `cd infra && sh scripts/install-npm-advanced.sh nginx-proxy-manager`.
   No pegues nunca estos ficheros también en *Advanced*: cada `location` aparecería dos veces y nginx rechazaría la configuración. **Migración (una sola vez):** el primer despliegue que traiga #819 falla en el paso «Instal·lar la configuració avançada del proxy host» porque *Advanced* aún tiene los bloques; producción no cambia. Entonces vacía *Advanced*, guarda y, enseguida, ejecuta `cd /opt/perseida && sh install-npm-advanced.sh nginx-proxy-manager` en el servidor (el CD ya ha copiado los ficheros), o vuelve a lanzar el job del CD. Comprueba que `curl.exe -s -o NUL -w "%{http_code}" https://perseida.duckdns.org:40431/api/events` responde `200`, no `301` (TG-670).
4. **Compruébalo** (en local, con `-k` porque el certificado es autofirmado):

   ```bash
   curl -kI http://perseida.localhost/            # 301 hacia https
   curl -k https://perseida.localhost/api/health  # 200 de la API
   curl -kI https://perseida.localhost/admin/     # index.html de la SPA, con su CSP
   curl -kI https://perseida.localhost/media/<fichero>
   ```

   El endpoint del chat `/api/ws` ya existe (TG-63, ADR-0030). El *handshake* debe responder `101 Switching Protocols` (un `404` significaría que la imagen `api` no tiene ninguna librería de WebSocket o que falta el `location`):

   ```bash
   curl -k -i -N --http1.1 --max-time 3 https://perseida.localhost/api/ws      -H "Connection: Upgrade" -H "Upgrade: websocket"      -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
   # HTTP/1.1 101 Switching Protocols  (curl then waits until --max-time)
   ```

   Un cliente real (p. ej. `wscat -n -c wss://perseida.localhost/api/ws`) debe enviar después, como primer frame, `{"type":"auth","token":"<access token>"}`: el servidor cierra con el código 4401 si ese frame no llega en `WS_AUTH_TIMEOUT_SECONDS` (por defecto 10) o el token no es válido. Una vez autenticado, el servidor envía un `ping` cada `WS_HEARTBEAT_SECONDS` (por defecto 30). Ambas son variables opcionales de `api` (están en `.env.example`), igual que `WS_MAX_ROOMS` (por defecto 20), `WS_MAX_FRAME_BYTES` (por defecto 65536) y `WS_SEND_TIMEOUT_SECONDS` (por defecto 5) y `WS_MAX_CONNECTIONS_PER_USER` (por defecto 3). El *heartbeat* debe ser mucho menor que `proxy_read_timeout` (3600 s en `websocket.conf`) para que el proxy nunca vea la conexión como inactiva.

### Límite de peticiones

Los endpoints públicos de eventos (`/api/events` y `/api/events/`, TG-351 y TG-51) conservan el límite compartido de 600 peticiones por minuto y ráfaga de 100. Los endpoints `/api/asteroids` mantienen su contador propio `asteroids_per_ip`, porque las designaciones nuevas llaman a JPL. El NAT de la UPC hace que estos límites de entrada de Nginx sean compartidos por todos los clientes; las peticiones que los superan reciben `429` en problem+json con `RATE_LIMITED`, `instance` y `Retry-After: 1`. El detalle del evento (`/api/events/{id}/details`, TG-55) mantiene ese límite general. El techo de salida de USNO es provisional y por proceso: 30 llamadas por minuto con ráfaga de 5, compartido entre los clientes y sin depender de IP, `lat` o `lon`; USNO no publica una cuota numérica y las peticiones resueltas desde la caché no consumen llamadas. NPM desactiva los logs de acceso y error en la ubicación `/api/events` porque los logs predeterminados incluyen la URI completa; esto también suprime los diagnósticos de error de NPM para estas rutas. `rate-limit.conf` lo instala el CD con el resto de la configuración avanzada (issue #819, véase *Proxy host*).

Seguir y dejar de seguir (`POST` y `DELETE` de `/api/users/{id}/follow`, TG-62) tienen su propio límite: zona `follow_per_ip` (10 peticiones por segundo, ráfaga de 100, la misma clave que las demás) y el mismo 429 problem+json con `RATE_LIMITED` y `Retry-After: 1`. La `location` es una regex anclada a esa ruta, de modo que el perfil y las listas de seguidores y seguidos no quedan dentro del límite.

- La zona (`limit_req_zone`) debe ir en el bloque `http` de nginx, al que la pestaña *Advanced* no llega. Está en `nginx-proxy-manager/http_top.conf`, que el Compose monta en `/data/nginx/custom/http_top.conf` (no en solo lectura: al arrancar, NPM hace `chown` de todo `/data` y falla con un fichero de solo lectura) (NPM lo incluye) y el CD copia a `/opt/perseida/nginx-proxy-manager/` con `infra/scripts/install-http-top.sh`: NPM hace el fichero de root al arrancar, así que el script lo escribe con un contenedor de un solo uso de la imagen de NPM (esté el proxy en marcha o no) cuando el usuario del despliegue ya no puede sobrescribirlo (hotfix 0.2.2).
- La ubicación que lo aplica es `nginx-proxy-manager/rate-limit.conf` (la instala el CD en `server_proxy.conf`). Usa las zonas y los map `$events_problem_instance` y `$asteroids_problem_instance`, todos definidos en `http_top.conf`.

> **El orden importa.** `rate-limit.conf` necesita la zona y el map de `http_top.conf`. Si no están, nginx no arranca y cae todo el proxy host.
>
> - **Para activarlo:** no hay que hacer nada a mano: el CD copia `http_top.conf` y recarga nginx antes de instalar `rate-limit.conf`.
> - **Para retirarlo** (o antes de un revert que quite el montaje de `http_top.conf`): primero despliega sin los `location` de `rate-limit.conf` (el CD instala el resto), y solo después quita el montaje.
> - **Si cambia la clave de la zona** (`$binary_remote_addr` → `$realip_remote_addr` en TG-643, o el revert de ese cambio): el reload no la aplica. nginx rechaza una zona viva con una clave distinta (`limit_req "events_per_ip" uses the "..." key while previously it used the "..." key`) y se queda con la configuración antigua, pero el paso del CD sale verde igualmente: `nginx -t` no compara con la zona viva y `nginx -s reload` solo envía la señal. Tampoco se aplica ningún guardado de *Advanced* hasta que se reinicia. Tras ese despliegue hay que reiniciar el proxy (unos segundos de corte): `cd /opt/perseida && docker compose restart reverse-proxy`. Compruébalo con `docker compose exec reverse-proxy nginx -T | grep limit_req_zone` (muestra el fichero, no la zona viva, por eso hace falta el reinicio), mira que `docker compose logs reverse-proxy` no tenga ese error, y solo después vuelve a ejecutar `sh install-npm-advanced.sh nginx-proxy-manager`.

- `docker compose up` no recrea el proxy si solo cambia el contenido de `http_top.conf`, así que el CD valida y recarga nginx tras cada despliegue (`nginx -t && nginx -s reload`). En local: `docker compose exec reverse-proxy nginx -s reload`.
- Test: `bash infra/scripts/test-rate-limit.sh` (requiere Docker; lo ejecuta el job `proxy` de la CI). `bash infra/scripts/test-npm-startup.sh` arranca la imagen real de NPM con el montaje de `http_top.conf` del Compose y comprueba que se levanta y carga la zona, y que con un montaje de solo lectura falla (regresión del hotfix 0.2.1). `bash infra/scripts/test-npm-advanced.sh` comprueba con la imagen real de NPM que `install-npm-advanced.sh` instala la configuración sin duplicarla y que no aplica una que nginx rechace o que choque con la pestaña *Advanced* (issue #819).
- El límite cuenta la dirección de la conexión TCP (`$realip_remote_addr`), no la de `$remote_addr`: NPM se fía de la cabecera `X-Real-IP` cuando la petición llega de una red privada, y en producción llegan todas así (NAT de la UPC), de modo que un cliente podría elegirse la clave. El test lo comprueba con una `X-Real-IP` falsa en cada petición (TG-643).

### Páginas públicas (Google Auth Platform)

Para publicar la pantalla de inicio de sesión como *In production*, Google pide una página principal, una política de privacidad y unas condiciones del servicio, todas públicas (TG-343). Son HTML estático en `nginx-proxy-manager/public/` (catalán, castellano e inglés en cada página, sin scripts), que el Compose monta de solo lectura en `/public` y el CD copia a `/opt/perseida/nginx-proxy-manager/public/`. `static.conf` las sirve en `/`, `/privacy` y `/terms` (coincidencia exacta: el resto de rutas siguen yendo a la API) con una CSP sin scripts.

- **Después del primer despliegue que las traiga**, comprueba (el CD instala el `static.conf` nuevo):

  ```bash
  curl -sI https://perseida.duckdns.org:40431/ | head -1          # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/privacy | head -1   # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/terms | head -1     # HTTP/2 200
  ```

- Para cambiar el texto basta con desplegar: nginx lee los ficheros en cada petición.
- Test: `bash infra/scripts/test-public-pages.sh` (necesita Docker; lo ejecuta el job `proxy` de la CI).

**Borrar una cuenta a petición** (la política de privacidad lo promete en 30 días como máximo). Aún no hay ningún endpoint: las cuentas se borran de forma lógica (`deleted_at`) y varias tablas apuntan a `users` con `RESTRICT`. En el servidor, con el correo de la petición:

```bash
cd /opt/perseida
# 1. Identificador de Google (clave de la sesión en Redis) e id del usuario.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -c "SELECT u.id, i.subject FROM users u JOIN user_identities i ON i.user_id = u.id WHERE u.email = '<correo>';"
# 2. Imágenes de sus publicaciones (TG-96): la cascada del paso 3 borra las filas, no los ficheros que
#    NPM sirve en público desde media_data, así que primero se guardan sus rutas (posts/<uuid>.jpg).
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -At -c "SELECT image_path FROM posts WHERE user_id = '<id>' AND image_path IS NOT NULL;" > deleted-images.txt
# 3. Primero las filas con RESTRICT; borrar el usuario borra en cascada publicaciones, mensajes, suscripciones y respuestas del quiz.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -v ON_ERROR_STOP=1 -c "BEGIN; DELETE FROM user_achievements WHERE user_id = '<id>'; DELETE FROM daily_streaks WHERE user_id = '<id>'; DELETE FROM outings WHERE author_id = '<id>'; DELETE FROM user_identities WHERE user_id = '<id>'; DELETE FROM users WHERE id = '<id>'; COMMIT;"
# 4. Sesiones: los miembros de user_sessions:<subject> son <sid>:<tipo>:<jti> y las claves, session:<tipo>:<jti>.
docker compose exec cache sh -c 'for m in $(redis-cli SMEMBERS user_sessions:<subject>); do redis-cli DEL "session:${m#*:}"; done; redis-cli DEL user_sessions:<subject>'
# 5. Los ficheros de imagen del paso 2 (los escribió el usuario de la API, que puede borrarlos).
#    deleted-images.txt siempre conserva las rutas que quedan por borrar: solo se sustituye, por las
#    que han fallado, cuando el bucle ha recorrido toda la lista. Si `exec` falla o se interrumpe, la
#    lista queda entera (borrar un fichero que ya no está no es un error). Si la línea acaba con
#    error, vuelve a ejecutarla hasta que acabe sin error y deleted-images.txt ya no esté.
docker compose exec -T api sh -c 'while read -r p; do rm -f "/app/media/$p" || echo "$p"; done' < deleted-images.txt > pending-images.tmp && mv pending-images.tmp deleted-images.txt && [ ! -s deleted-images.txt ] && rm deleted-images.txt
```

Después, responde la petición desde el correo del equipo.

**Consola de Google Cloud** (alguien con acceso al proyecto; no lo hace el CD):

1. *Search Console*: la propiedad `https://perseida.duckdns.org:40431/` (prefijo de URL) se verifica con el método *etiqueta HTML*; la etiqueta ya está en `index.html`. Pulsa *Verificar* cuando las páginas estén desplegadas.
2. *Google Auth Platform → Branding*: nombre de la app `Perseida`, correo de asistencia y de contacto del desarrollador (el correo del equipo, `perseida.fib@gmail.com`), *Application home page* `https://perseida.duckdns.org:40431/`, *privacy policy* `…/privacy`, *terms of service* `…/terms` y dominio autorizado `perseida.duckdns.org` (ya está). **Sin logo**: activa la verificación de marca.
3. *Audience → Publish app*: el estado pasa a *In production*. Con los ámbitos `openid`, `email` y `profile`, Google no pide verificación.
4. Inicia sesión en la app con una cuenta de Google que no sea usuaria de test.

### Imágenes de las publicaciones (TG-96)

La API guarda las imágenes de las publicaciones en el volumen `media_data` (`/app/media/posts/`), y NPM las sirve en `/media/posts/...` con las cabeceras de `static.conf`. NPM acepta cuerpos de hasta 2000 MB (su `nginx.conf`); `security-headers.conf` lo rebaja a 6 MB (`client_max_body_size`: una imagen de 5 MB y su texto), de modo que una subida mayor recibe `413` del proxy antes de llegar a la API, con el mismo problem+json y el mismo código que la API (`IMAGE_TOO_LARGE`). La `location` de /api/events de `rate-limit.conf` repite este `error_page`, porque nginx descarta los heredados en una `location` que tiene los suyos.

- El CD instala a la vez los `security-headers.conf` y `rate-limit.conf` nuevos (issue #819): el segundo usa la `location` del 413 del primero.
- **Tras el primer despliegue que lo traiga**, da el volumen al usuario de la API, una sola vez. La imagen crea `/app/media` del `appuser` (uid 1001) y un volumen nuevo hereda ese propietario, pero `perseida_media_data` ya existe desde TG-89 y puede ser de root:

     ```bash
     cd /opt/perseida
     docker compose exec -u 0 api chown 1001:1001 /app/media
     docker compose exec api sh -c 'touch /app/media/.w && rm /app/media/.w'   # sin error: la API puede escribir
     ```

- **Comprobación:** publica una publicación con imagen desde la app y abre su `image_url`; un cuerpo de más de 6 MB responde `413` con `"code":"IMAGE_TOO_LARGE"`.
- **Test:** `bash infra/scripts/test-upload-size.sh` (necesita Docker; lo ejecuta el job `proxy` de la CI).

### Panel de administración (TG-77)

El CD compila el panel y lo deja en el volumen `admin_dist`; no se hace nada a mano.

1. El job `admin-bundle` de `.github/workflows/cd.yml` ejecuta `expo export --platform web` en `frontend/`, con `EXPO_PUBLIC_API_BASE_URL` y `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: variables públicas (nunca secretos) del environment `production` de GitHub: las del APK viven en `android-release` y aquí no se resuelven, así que hay que definirlas también en `production`. `frontend/app.json` tiene `experiments.baseUrl: "/admin"`, así que todos los archivos se piden bajo `/admin/`. Si no hay `index.html`, o los archivos no se piden bajo `/admin/`, el job falla y **no se despliega nada**.
2. El job `deploy`, después de `deploy.sh` y de recargar el proxy (si el panel falla, la configuración del proxy ya se ha aplicado), envía el paquete por SSH a `install-admin-dist.sh`. Lo extrae a una carpeta temporal del volumen y cambia el contenido de golpe, con un contenedor de un solo uso de la misma imagen que el proxy (el proxy monta el volumen solo en lectura). La API y el proxy no se paran. Un paquete malo (que no es un `.tar.gz`, o sin `index.html`) se rechaza con un mensaje claro y se queda el panel que había.
3. Compruébalo tras un despliegue: `curl -sI https://<host>/admin/` responde 200, y `curl -s https://<host>/admin/panel` devuelve el mismo `index.html` (el proxy cae en él para las rutas de la SPA).

Test: `bash infra/scripts/test-admin-dist.sh` (necesita Docker; la CI lo ejecuta en el job `proxy`). Usa un volumen de prueba y nunca toca el de producción.

### Base de datos local de la app web (expo-sqlite, TG-66)

La app guarda una base de datos SQLite local también en la web (React Native Web, el mismo paquete que el panel de administración). `expo-sqlite` ejecuta SQLite como WebAssembly en un worker y necesita `SharedArrayBuffer`, así que la página tiene que estar aislada entre orígenes. El bloque `location ^~ /admin/` de `nginx-proxy-manager/static.conf` añade:

- `Cross-Origin-Embedder-Policy: credentialless` (junto al `Cross-Origin-Opener-Policy: same-origin` que ya estaba). `credentialless`, no `require-corp`: las imágenes de terceros sin `Cross-Origin-Resource-Policy` (APOD, teselas del mapa, avatares de Google) se siguen cargando, solo que sin cookies. Safari no soporta `credentialless`: allí la página no queda aislada.
- El login con Google en la web es una redirección completa, no una ventana emergente (TG-849): con COOP `same-origin`, la ventana perdería `window.opener` al pasar por accounts.google.com. Google vuelve a `/admin/oauth/callback`, una ruta más de la SPA con las mismas cabeceras.
- `'wasm-unsafe-eval'` en `script-src`: permite compilar WebAssembly; `eval()` sigue bloqueado.
- `worker-src 'self' blob:`: con la página aislada, Expo crea el worker de expo-sqlite desde una URL `blob:`, que `script-src` no permite; sin esta directiva la base no se abre nunca y no sale ningún error. Solo afecta a los workers.
- Un `location ~* \.wasm$` anidado que sirve los `.wasm` como `application/wasm`: el `mime.types` de la imagen de NPM no tiene `wasm` y los enviaría como `application/octet-stream`. Un `.wasm` que no está en el paquete da 404.
- `frame-src https://www.youtube.com`: el único host de vídeo de la página del APOD (TG-832). `apod.nasa.gov` no se permite: redirige a `science.nasa.gov`, que envía `X-Frame-Options: SAMEORIGIN` y no se puede enmarcar. Firefox no tiene iframes `credentialless`, así que en esta página aislada no puede mostrar el reproductor de YouTube: la app muestra un enlace que abre el vídeo en una pestaña nueva (`ApodVideo.web.tsx`).

En desarrollo, `frontend/metro.config.js` envía las mismas dos cabeceras desde el servidor de Metro y empaqueta los `.wasm` como asset (documentación de Expo, expo-sqlite, *Web setup*).

**Después del primer despliegue que lo traiga**, vuelve a pegar el `static.conf` nuevo en *Advanced* (sustituye la copia vieja, no añadas una segunda) y comprueba:

```bash
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -i '^cross-origin'
# Cross-Origin-Opener-Policy: same-origin
# Cross-Origin-Embedder-Policy: credentialless
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "script-src [^;]*"
# script-src 'self' 'wasm-unsafe-eval'
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "worker-src [^;]*"
# worker-src 'self' blob:
curl -sI "https://perseida.duckdns.org:40431/admin/assets/<ruta del .wasm en el paquete>" | grep -i '^content-type'
# Content-Type: application/wasm
```

La ruta del `.wasm` está en el paquete (`find <paquete> -name '*.wasm'` después de `expo export --platform web`). En la consola del navegador de `/admin/`, `crossOriginIsolated` tiene que ser `true` (Chrome, Edge, Firefox).

Test: `bash infra/scripts/test-admin-headers.sh` (necesita Docker; la CI lo ejecuta en el job `proxy`). Sirve un paquete de prueba con `static.conf` y el `mime.types` de la imagen de NPM.

### Volúmenes

- `media_data` es compartido: `api` escribe en él la multimedia de los usuarios y NPM lo monta en lectura en `/media`.
- `admin_dist` contiene el panel de administración compilado (TG-77), montado en lectura en `/admin`; el CD lo llena (véase «Panel de administración»). Como `media_data`, es un volumen nombrado: sobrevive a `docker compose down` y a los redespliegues, no depende de dónde esté el repositorio en el servidor y NPM solo puede leerlo.

## Cabeceras de seguridad

La API envía sus propias cabeceras de seguridad (`nosniff`, una `Content-Security-Policy` de `default-src 'none'`, `X-Frame-Options`, `Referrer-Policy`, `no-store` en los endpoints de autenticación y de usuario, y HSTS cuando la petición llega por HTTPS). El TLS termina en nginx-proxy-manager, así que el proxy añade HSTS y las políticas de las dos cosas que la API no sirve: el panel de administración (CSP estricta: ningún script en línea ni de terceros) y los ficheros de los usuarios (`sandbox` y `nosniff`, para que un fichero subido nunca pueda ejecutarse como página). Los bloques para pegar, con los motivos, están en `nginx-proxy-manager/static.conf` (panel de administración y ficheros de los usuarios, dentro de sus `location`) y `nginx-proxy-manager/security-headers.conf` (HSTS de la API). Compruébalos tras cada cambio con `curl -sI https://<host>/` y la consola del navegador (una violación de la CSP queda registrada ahí).

## Equipo

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
