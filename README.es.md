<p align="center">
  <img src="assets/logo-wordmark.png" alt="Perseida" width="320">
</p>

# Perseida

[English](README.md) | [Català](README.ca.md) | **Español**

**Perseida** es una aplicación móvil multiplataforma de divulgación, exploración y seguimiento de fenómenos astronómicos, desarrollada como proyecto de PES (UPC-FIB). Este monorepo contiene la app móvil y el panel de administración, el backend, la infraestructura y la documentación del proyecto.

Para empezar a contribuir, consulta la [guía de onboarding de ingeniería](obsidian_vault/guies/onboarding-enginyeria.md), que enlaza las prácticas vigentes y las fuentes de verdad del proyecto (en catalán).

## Qué ofrece la app

- **Mapa** interactivo y **lista** filtrable de eventos astronómicos activos y próximos; eventos creados por los usuarios, suscripción, detalles y exportación al calendario (`.ics`).
- **APOD**: imagen astronómica del día de la NASA.
- **Gamificación**: racha diaria, logros desbloqueables, quiz diario de astrofísica, minijuego de astronomía para retar a amigos.
- **Comunidad**: seguimiento de usuarios, salas de chat de evento, chats 1-a-1, feed social y perfil de explorador (nivel, trofeos); *opcional:* votación de fotografías y publicaciones efímeras de 24 h.
- **Zonas de observación** recomendadas a partir de meteorología, contaminación lumínica y ubicación del evento.
- **Notificaciones** (FCM), **modo offline**, **multilingüe** (catalán, castellano, inglés) y **panel de administración**.

Consulta el [README del frontend](frontend/README.es.md) para la lista completa.

## Estructura del repositorio

| Directorio | Contenido |
|---|---|
| [`backend/`](backend/README.es.md) | Servicio FastAPI: API REST, chat en tiempo real (WebSocket) y planificador dentro del proceso. Arquitectura hexagonal. |
| [`frontend/`](frontend/README.es.md) | App móvil React Native + Expo (por ahora APK de Android) y panel de administración (React Native Web). |
| [`infra/`](infra/README.es.md) | Configuración de Docker Compose y de despliegue, CI/CD (GitHub Actions). |
| [`obsidian_vault/`](obsidian_vault/README.es.md) | Documentación del proyecto como vault de Obsidian: contexto compartido para el equipo y los asistentes de IA. |

## Visión general del sistema

Todo se ejecuta en **un único servidor de Virtech** orquestado con **Docker Compose**.

```mermaid
flowchart LR
    PHONE[App Android<br/>SQLite outbox + cache] -- REST / WSS: 443 local, 40431 prod --> NPM
    ADMIN[Navegador admin<br/>admin SPA] -- HTTPS SPA + REST --> NPM
    subgraph VIRTECH[Servidor Virtech - Docker Compose]
        NPM[nginx-proxy-manager<br/>TLS, sirve media + SPA admin]
        API[api<br/>FastAPI: REST + WebSocket + APScheduler]
        MOD[moderation<br/>SingGuard + Falconsai, no en producción]
        REDIS[(Redis 8<br/>cache + pub/sub)]
        PG[(PostgreSQL 18<br/>+ PostGIS)]
        VOL[(volumen media)]
        NPM -- proxy_pass --> API
        API -. moderación asíncrona, aún sin conectar .-> MOD
        API --> REDIS
        API --> PG
        API --- VOL
        NPM --- VOL
    end
    API --> NASA[NASA Open APIs<br/>APOD, NeoWs]
    API --> OTHER[APIs de meteo y<br/>contaminación lumínica]
    API --> FCM[Firebase Cloud Messaging]
    PHONE -- OAuth2 + PKCE --> GOOGLE[Google Identity]
    API -- JWKS --> GOOGLE
    GHA[GitHub Actions] -- push imagen --> GHCR[GHCR]
    GHA -- SSH: render .env + compose up --> VIRTECH
    VIRTECH -- pull imagen --> GHCR
```

Limitaciones conocidas (asumidas en un proyecto académico): un único servidor es un punto único de fallo, sin escalado horizontal ni copias de seguridad automáticas. iOS es compatible (React Native) pero no se despliega, ya que requeriría un Mac, una cuenta de Apple Developer y una clave APNs.

Detalles: [infraestructura](infra/README.es.md) · [arquitectura del backend](backend/README.es.md#arquitectura-hexagonal) · [arquitectura del frontend](frontend/README.es.md#arquitectura).

## Stack tecnológico

| Área | Tecnología |
|---|---|
| Frontend | React Native + Expo, TypeScript, Tailwind, i18next, SQLite, `pnpm` |
| Backend | Python, FastAPI, SQLModel + Alembic, APScheduler, `uv` |
| Datos | PostgreSQL 18 + PostGIS, Redis 8 |
| Moderación | Modelos locales (reglas de spam + SingGuard para texto, Falconsai para imagen). El servicio y el cliente del backend existen; ninguna funcionalidad los usa todavía y no está desplegado en producción. La moderación asíncrona sigue prevista ([detalle](infra/README.es.md#servicio-de-moderación)) |
| Autenticación | Google OAuth2 + PKCE |
| Infraestructura | Docker Compose, nginx-proxy-manager, GitHub Actions, GHCR |
| Calidad | `ruff`, `mypy`, ESLint, Prettier, `pytest`, Jest, SonarQube Cloud |

## Puesta en marcha (desarrolladores)

Requisitos: [Docker](https://docs.docker.com/get-docker/), [`uv`](https://docs.astral.sh/uv/) (instala Python 3.14 solo), Node.js con [`pnpm`](https://pnpm.io) (versión fijada en `frontend/package.json`) y, para el móvil, Android Studio/SDK o la app Expo Go (sin inicio de sesión con Google).

1. **Clonar y rama.** `git clone` del repositorio y crea `feature/*` desde `develop` (o, en una pila de PR apiladas con `gh stack`, desde la `feature/*` anterior; ver [Flujo de trabajo](#flujo-de-trabajo-y-convenciones)).
2. **Base de datos y caché.** Desde `infra/`: `cp .env.example .env`, rellena los valores locales (nunca hagas commit de `.env`) y ejecuta `docker compose up -d db cache` (o todo el stack con `docker compose up -d --build`; ver el [README de infra](infra/README.es.md)).
3. **Backend.** Desde `backend/`: `cp .env.example .env` (con `POSTGRES_HOST=localhost`), `uv sync`, `uv run alembic upgrade head` y `uv run uvicorn app.main:app --reload`. La API queda en `http://127.0.0.1:8000/api/docs`. Detalle y comprobaciones: [README del backend](backend/README.es.md).
4. **Frontend.** Desde `frontend/`: `cp .env.example .env`, define `EXPO_PUBLIC_API_BASE_URL` (emulador Android: `http://10.0.2.2:8000`; móvil físico: la IP LAN de tu ordenador) y, para el inicio de sesión con Google, los client ids `EXPO_PUBLIC_GOOGLE_*` (valores públicos, en las *Actions variables* de GitHub). Después `pnpm install --frozen-lockfile` y `pnpm expo start` (o `pnpm web`).
5. **El inicio de sesión con Google en el móvil** necesita una build nativa, no Expo Go: `pnpm expo run:android`. Ver el [README del frontend](frontend/README.es.md), que explica también cómo compilar el APK en la nube con EAS (sin Android Studio).
6. **Antes de abrir una PR:** `uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest` en `backend/`, y `pnpm lint && pnpm typecheck && pnpm test` en `frontend/`.

## Desarrollo con PostgreSQL

El backend utiliza PostgreSQL 18 con PostGIS y se conecta de forma asíncrona mediante `asyncpg`.

Para iniciar un contenedor local de PostgreSQL para desarrollo, utiliza la imagen oficial:

```bash
docker run --name perseida-postgres \
  -e POSTGRES_DB=perseida \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=change_me \
  -p 5432:5432 \
  -d postgres:18
```

Este comando inicia únicamente PostgreSQL; no inicia el backend ni instala PostGIS. Si necesitas las funcionalidades geoespaciales del proyecto, utiliza una imagen que incluya PostGIS.

Las dependencias de Python se gestionan con `uv`. Las versiones de las dependencias deben fijarse exactamente mediante `==`, y hay que mantener actualizado el archivo `backend/uv.lock`.

## Flujo de trabajo y convenciones

- Scrum: 3 sprints de unas 3 semanas, un Scrum Master que rota cada sprint y el profesorado de la asignatura como Product Owner (el cliente). El backlog está en Taiga.
- Releases: una por sprint, SemVer a partir de `0.1.0`. El Scrum Master del sprint crea `release/*` antes de la sprint review; al fusionar en `main` se despliega el backend y se publica el APK en una release de GitHub.
- GitFlow: `main` (producción, dispara el CD), `develop` (integración, CI), `feature/*`, `release/*`, `hotfix/*`. Sin push directo a `main`/`develop`.
- Toda PR hacia `develop` necesita CI en verde y la aprobación de alguien que no sea el autor.
- El código generado con asistentes de IA pasa por la misma revisión y los mismos quality gates; el autor de la PR es responsable de él.
- No hagas nunca commit de secretos ni de ficheros `.env`.

## Contrato de servicio con Spotwise (grupo 21B)

- **Proporcionado:** `GET /api/events/active` y `GET /api/events/upcoming` devuelven eventos astronómicos relevantes (título, descripción corta, categoría como `lunar`, `solar`, `meteor_shower`).
- **Consumido:** la búsqueda de espacios de Spotwise (bibliotecas y cafeterías de Barcelona) para sugerir puntos de encuentro en los eventos.
- El contrato se acordó en el Sprint 1; los cambios en los Sprints 2-3 deben notificarse y justificarse, ya que afectan a ambos equipos.

## Enlaces del proyecto

- Repositorio: [pes2627q1-21-gei-upc/perseida](https://github.com/pes2627q1-21-gei-upc/perseida)
- Backlog (Taiga): [alexga03-astronomia-pes](https://tree.taiga.io/project/alexga03-astronomia-pes)
- SonarQube Cloud: [pes2627q1-21-gei-upc_perseida](https://sonarcloud.io/project/overview?id=pes2627q1-21-gei-upc_perseida)

## Licencia

Distribuido bajo la [GNU Affero General Public License v3.0](LICENSE).

## Equipo

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
