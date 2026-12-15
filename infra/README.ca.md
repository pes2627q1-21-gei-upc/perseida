# Perseida · Infraestructura

[English](README.md) | **Català** | [Español](README.es.md)

> 🚧 **En construcció.** El projecte és en fase d'incepció/primer sprint. El contingut següent descriu l'estat **previst** segons la documentació del projecte i pot canviar.

Configuració de Docker i de desplegament de **Perseida**, una aplicació multiplataforma de divulgació i seguiment de fenòmens astronòmics (projecte de PES, UPC-FIB). Defineix com s'executa tot el sistema en local i en producció.

## Visió general del desplegament

Tot s'executa en **un únic servidor proporcionat per Virtech**, orquestrat amb **Docker Compose** (Kubernetes s'ha descartat explícitament: amb un sol host físic només afegeix overhead de control plane i el punt únic de fallada continua sent el servidor).

```mermaid
flowchart TB
    PHONE[App Android] -- HTTPS / WSS: 443 local, 40431 prod --> NPM
    ADMIN[Navegador admin] -- HTTPS SPA + REST --> NPM
    subgraph VIRTECH[Servidor Virtech - Docker Compose]
        NPM[nginx-proxy-manager<br/>TLS, proxy_pass, media + SPA admin]
        API[api<br/>FastAPI: REST + WebSocket + APScheduler]
        MOD[moderation<br/>SingGuard + Falconsai<br/>perfil moderation, no a producció]
        REDIS[(redis 8<br/>cache + pub/sub)]
        PG[(postgres 18 + PostGIS)]
        VOL[(volum media)]
        NPM -- proxy_pass --> API
        API -. worker de moderació asíncrona, apagat a producció .-> MOD
        API --> REDIS
        API --> PG
        API --- VOL
        NPM --- VOL
    end
    API --> NASA[NASA Open APIs]
    API --> OTHER[APIs de meteo / contaminació lumínica]
    API --> FCM[Firebase Cloud Messaging]
    PHONE -- OAuth2 + PKCE --> GOOGLE[Google Identity]
    API -- JWKS --> GOOGLE
    GHA[GitHub Actions] -- push imatge --> GHCR[GHCR]
    GHA -- SSH: render .env + compose up --> VIRTECH
    VIRTECH -- pull imatge --> GHCR
```

## Serveis (Docker Compose)

| Servei | Rol |
|---|---|
| `nginx-proxy-manager` | Punt d'entrada únic: HTTPS/TLS (certificats gestionats), proxy cap a l'API, upgrade de WebSocket, serveix els fitxers multimèdia dels usuaris des del volum compartit i el bundle estàtic del panell d'administració. |
| `api` | Imatge del backend `perseida-api:<git-sha>`. Un sol procés: REST + WebSocket + APScheduler. Executa les migracions d'Alembic a l'entrypoint abans d'arrencar. |
| `postgres` | PostgreSQL 18 + PostGIS, volum `pgdata` (font de veritat). |
| `redis` | Redis 8, cache amb TTL i pub/sub. Res essencial viu només aquí. |
| `moderation` | Servei local de moderació: regles de spam + SingGuard-0.8b (text) i Falconsai (imatges). Amb el perfil `moderation`; producció no l'arrenca (vegeu més avall). |

### Servei de moderació

- **Models:** el text passa per unes regles de spam i després per SingGuard-0.8b; les imatges, per `Falconsai/nsfw_image_detection`. Tot s'executa en local i en execució no es descarrega res.
- **Límits:** `cpus: "1.0"`, `mem_limit: 2300m`, amb healthcheck a `/health`.
- **Xarxa:** només a la xarxa `internal`, sense ports publicats. `api` no en depèn per arrencar.
- **Perfil:** `moderation`. Sense activar-lo el servei no arrenca, i **producció no l'arrenca**.
- **Imatge:** `perseida-moderation:latest` es construeix en local i no es publica a cap registre.
- **Estat:** el backend té un client, però cap funcionalitat l'usa encara.

Ordres, contracte, versions i llicències: [README del servei](moderation/README.md). Decisió: [ADR-0041](../obsidian_vault/decisions/0041-moderacio-local-asincrona-amb-singguard-i-falconsai.md).

## CI/CD (GitHub Actions)

- **CI** a cada PR cap a `develop`/`main`, amb filtres per ruta i cache de dependències `uv`/`pnpm`: format, linters i tipus → tests amb cobertura → SonarQube Cloud → Quality Gate. Obligatori per fusionar.
- **CD** a cada push a `main` (fusió de release o hotfix):
  1. Construeix la imatge del backend (el job `image` reutilitza `backend-docker.yml`), l'etiqueta amb el `git-sha` (`sha-<7 caràcters>`) i la puja a **GHCR**, encara que no hagi canviat cap fitxer del backend.
  2. Es connecta al servidor de Virtech per **SSH**, copia `docker-compose.yml`, `deploy.sh` i `backup-db.sh`, renderitza el `.env` des dels secrets i variables de GitHub (`chmod 600`) i executa `deploy.sh`: baixa la imatge, fa `docker compose up` i comprova el healthcheck amb un temps d'espera.
  3. Si el healthcheck falla, fa rollback automàtic a la versió anterior i el job acaba en error.
  4. Publica l'**APK** del frontend en una release de GitHub.
- Versionat: SemVer a partir de `0.1.0`, una release per sprint, automatitzat pel pipeline.
- Rollback: automàtic quan falla el healthcheck, manual amb `deploy.sh --rollback <tag>` (vegeu *Desplegament a producció (CD)* més avall).
- El repositori també conté una automatització que desbloqueja US, tasques i issues de Taiga (`.github/workflows/taiga-unblock.yml`, cada 15 minuts): desmarca l'element quan tots els `#N` de la seva nota de bloqueig (`Bloquejada per: #31, #33`) estan tancats. Format i detall a `obsidian_vault/convencions/definition-of-done.md`.

## GHCR — Permisos i visibilitat del paquet

La imatge del backend es publica a **GitHub Container Registry** (`ghcr.io`) sota el namespace de l'organització:

```
ghcr.io/pes2627q1-21-gei-upc/perseida-api:<tag>
```

### Permisos automàtics (GITHUB_TOKEN)

El workflow de CI/CD utilitza el token natiu `GITHUB_TOKEN` — sense necessitat de PAT ni secrets manuals:

| Àmbit | Motiu |
|---|---|
| `contents: read` | Clonar el repositori al runner |
| `packages: write` | Publicar la imatge a GHCR i actualitzar-ne les metadades |

GitHub redueix automàticament els permisos de `packages` a `read` en pull requests provinents de forks externs per seguretat.

### Descarregar i executar la imatge (docker pull i run)

Per descarregar la imatge des de GHCR:

```bash
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:latest
# o per tag de commit o branca:
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:sha-a1b2c3d
docker pull ghcr.io/pes2627q1-21-gei-upc/perseida-api:develop
```

Per arrencar el contenidor de l'API de forma independent (fora de Docker Compose), cal injectar les variables d'entorn requerides pel backend:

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

### Variables d'entorn del backend

El servei FastAPI (`perseida-api`) utilitza les següents variables d'entorn per a la connexió i configuració:

| Variable | Requerida | Descripció | Exemple |
|---|---|---|---|
| `POSTGRES_DB` | Sí | Nom de la base de dades PostgreSQL | `perseida` |
| `POSTGRES_USER` | Sí | Usuari de la base de dades | `perseida` |
| `POSTGRES_PASSWORD` | Sí | Contrasenya de la base de dades | `secret` |
| `POSTGRES_HOST` | Sí | Host o nom de servei de PostgreSQL | `postgres` o `localhost` |
| `POSTGRES_PORT` | Sí | Port de PostgreSQL | `5432` |
| `REDIS_HOST` | No | Host o nom de servei de Redis | `cache` o `localhost` |
| `REDIS_PORT` | No | Port del servei Redis | `6379` |
| `APP_ENV` | No | Entorn d'execució (`local`, `production`) | `production` |
| `API_IMAGE_TAG` | No | Etiqueta o SHA de commit de la imatge a GHCR (usat per a rollbacks) | `latest` o `sha-a1b2c3d` |
| `GOOGLE_CLIENT_IDS` | Sí | Audiències acceptades dels tokens d'identitat de Google: clients OAuth (web, Android, iOS), separats per comes | `1234-web.apps.googleusercontent.com,5678-ios.apps.googleusercontent.com` |
| `JWT_SECRET` | Sí | Secret per a signatures JWT de sessió (com a mínim 32 caràcters) | `<sortida d'openssl rand -hex 32>` |
| `NASA_API_KEY` | Sí | Clau de l'API de la NASA per a l'APOD (l'API no arrenca sense); en local val `DEMO_KEY`, amb límit de peticions | `<clau d'https://api.nasa.gov>` |
| `ACCESS_TOKEN_MINUTES` | No | Temps d'expiració dels access tokens en minuts (per defecte: 15) | `15` |
| `REFRESH_TOKEN_DAYS` | No | Temps d'expiració dels refresh tokens en dies (per defecte: 30) | `30` |
| `CORS_ALLOWED_ORIGINS` | No | Orígens del navegador que admet CORS, separats per comes (per defecte: `https://perseida.duckdns.org:40431`, `https://perseida.duckdns.org` i els ports locals d'Expo i de l'API `8081`, `19006` i `8000` a `localhost`/`127.0.0.1`). Si es defineix, substitueix els per defecte | `https://perseida.duckdns.org:40431,http://localhost:8081` |
| `CORS_ALLOWED_ORIGIN_REGEX` | No | Orígens addicionals que admet CORS, com a expressió regular (per defecte: cap) | `http://localhost:\d+` |

### Configuració inicial: fer el paquet públic (un sol cop, manual)

Quan la imatge es puja per primer cop, GitHub crea el paquet com a **privat** per defecte. Per a un projecte acadèmic obert, es recomana canviar-lo a **públic** a través de la interfície web de GitHub:

1. Vés al repositori a GitHub: `https://github.com/pes2627q1-21-gei-upc/perseida`.
2. Fes clic a **Packages** (a la barra lateral dreta) → `perseida-api`.
3. Fes clic a **Package settings** (a la barra lateral de configuració del paquet).
4. A la secció **Danger Zone**, fes clic a **Change visibility** i selecciona **Public**.

### Vinculació del paquet al repositori

En el primer push, GitHub vincula el paquet al repositori mitjançant l'etiqueta `org.opencontainers.image.source`, que `docker/metadata-action` fixa automàticament a la URL del repositori. `github.repository_owner` només decideix quin compte és propietari del paquet.

## Desplegament a producció (CD)

`.github/workflows/cd.yml` s'executa a cada push a `main` (i a mà des de `main`). Un push o PR a `develop` o a una branca `feature/*` no el dispara mai. Jobs, en ordre: `verify-config` (comprova tots els secrets i variables, abans de tocar el servidor) → `image` (construeix i puja a GHCR) → `deploy` (entorn `production`).

> **Cap secret no entra mai al repositori.** Els secrets i variables viuen només a GitHub (**Settings → Secrets and variables → Actions**); aquest README en llista els *noms*, mai els valors. El `.env` es genera al servidor i està ignorat per git. Crea'ls com a secrets i variables **de repositori**, no com a secrets de l'entorn `production`: `verify-config` no fa servir aquest entorn i els donaria per absents.

### Secrets i variables requerits

`verify-config` llista tots els noms que falten i falla abans de tocar el servidor. Els noms surten d'`infra/.env.example` (menys els de sota que es defineixen en un altre lloc) més els `SSH_*`. Els noms marcats com a Secret han de ser secrets: `verify-config` també falla si algun existeix només com a variable, perquè una variable es veu sense emmascarar als logs públics. La resta poden ser una cosa o l'altra. Els valors no poden tenir salts de línia ni cometes simples.

| Nom | Tipus | Què és |
|---|---|---|
| `SSH_HOST` | Secret | Host al qual es connecta el runner (el nom públic del NAT de la VM de Virtech) |
| `SSH_PORT` | Secret | Port SSH (ara el port NAT que arriba al `8089` de la VM) |
| `SSH_USER` | Secret | Usuari SSH de la VM |
| `SSH_PRIVATE_KEY` | Secret | Part privada de la clau de desplegament dedicada (ed25519) |
| `SSH_KNOWN_HOSTS` | Secret | Línia(es) de la clau del servidor, p. ex. de `ssh-keyscan -p <port> <host>`; la connexió mai desactiva la verificació de la clau |
| `POSTGRES_PASSWORD` | Secret | Contrasenya de la base de dades de producció (aleatòria, només per a producció) |
| `POSTGRES_DB`, `POSTGRES_USER` | Secret | Nom i usuari de la base de dades de producció |
| `JWT_SECRET` | Secret | Clau dels JWT de sessió, com a mínim 32 caràcters (`openssl rand -hex 32`) |
| `NASA_API_KEY` | Secret | Clau de l'API de la NASA per a l'APOD (<https://api.nasa.gov>) |
| `SPOTWISE_API_TOKEN` | Secret | Token del servei d'espais de Spotwise per als punts de trobada (TG-352); Spotwise el passa per privat |
| `SPOTWISE_URL` | Variable (opcional) | URL base de Spotwise. A producció, l'adreça privada `http://172.16.4.42:8080`: el port NAT públic `:40420` no s'hi arriba des de dins del servidor. Sense ella, l'app usa la seva URL per defecte |
| `FCM_CREDENTIALS_JSON` | Secret | JSON del compte de servei de Firebase, en una sola línia, per enviar notificacions push (TG-73); el CD (`verify-config`) l'exigeix; l'API sola arrenca sense ell, amb el push desactivat |
| `POSTGRES_PORT` | Variable | Port de la base de dades |
| `BACKUP_KEEP` | Variable | Còpies de la base de dades que es conserven abans d'esborrar la més antiga (enter >= 1, `5`); vegeu *Còpies de seguretat de la base de dades* |
| `POSTGRES_HOST` | Variable | `postgres` (àlies de xarxa del servei de base de dades) |
| `REDIS_HOST` | Variable | `redis` (àlies de xarxa del servei de cache) |
| `REDIS_PORT`, `CACHE_DEFAULT_TTL_SECONDS` | Variable | Port de Redis i TTL per defecte de la cache |
| `SCHEDULER_ENABLED`, `SCHEDULER_TIMEZONE` | Variable | Interruptor del planificador i fus horari IANA |
| `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` | Variable | Segons entre execucions de la tasca de recordatoris d'esdeveniments (`300`) |
| `APP_ENV` | Variable | `production` |
| `GOOGLE_CLIENT_IDS` | Variable | Client ids OAuth (web, Android, iOS), separats per comes; valors públics |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | Variable | Durades de la sessió (`15` i `30`) |
| `HTTP_PORT`, `HTTPS_PORT` | Variable | Ports que publica nginx-proxy-manager a la VM (`8080` i `8081`; només el `8080`–`8088` és accessible des de fora) |

No es defineixen a GitHub: `API_IMAGE_TAG` (`deploy.sh` hi posa la imatge del commit), `BACKUP_DIR` (opcional; per defecte `~/perseida/backups`, vegeu *Còpies de seguretat de la base de dades*), `NPM_ADMIN_PORT` (per defecte `81`, només a `127.0.0.1`), `PORT` (només desenvolupament local) i `GITHUB_TOKEN` (automàtic).

Requisits del servidor: Docker Engine amb Compose 2.22 o superior (`pull --policy`), `flock` (de `util-linux`), l'usuari SSH al grup `docker` i `/opt/perseida` amb permís d'escriptura per a aquest usuari.

### Com es genera el `.env`

`infra/scripts/render_env.py` el construeix amb els secrets i variables de l'execució:

1. `check` falla, indicant quines en falten, si algun nom d'`infra/.env.example` (o algun `SSH_*`) no té secret ni variable.
2. `mask` registra cada valor secret amb `::add-mask::`, de manera que als logs surt com a `***`.
3. `render` escriu línies `NOM='valor'` per la sortida estàndard. El runner les passa per SSH a un fitxer temporal del servidor creat amb `umask 077`; es comprova que no sigui buit, es posa `chmod 600` i es mou a `/opt/perseida/.env` d'un sol cop, així un render fallit no trepitja mai un bon `.env`. El `.env` no toca mai el disc del runner, el repositori ni els logs.

El servidor baixa la imatge de GHCR amb el `GITHUB_TOKEN` temporal del job (`docker login` per stdin i `docker logout` al final), de manera que el paquet pot continuar privat.

`BACKUP_KEEP` es renderitza al `.env` com qualsevol altra variable; `BACKUP_DIR` és opcional (`ENV_OPTIONAL` a `cd.yml`): només es renderitza si hi ha una variable de GitHub amb una ruta absoluta, perquè GitHub no admet variables buides. `deploy.sh` només llegeix aquests dos noms del `.env`, mai els secrets.

### Rollback automàtic

`deploy.sh <tag>` baixa la imatge si falta, fa una còpia de la base de dades si hi ha migracions pendents (vegeu *Còpies de seguretat de la base de dades*), executa `docker compose up -d` i espera fins a `HEALTH_TIMEOUT` segons (120 per defecte) que `GET /api/health` respongui 200 amb `status: ok` (el mateix Compose pot rendir-se abans, quan s'hi rendeix el healthcheck del contenidor, uns 65 s amb la configuració actual; el resultat és el mateix). Quan ho fa, el tag es desa a `/opt/perseida/.deployed-tag`. Quan no:

1. S'atura l'API.
2. **Sonda:** s'arrenca la imatge anterior (el tag de `.deployed-tag`) **sense migracions** i amb el mateix `.env`, en un contenidor temporal.
   - Si no respon, la causa és la configuració o la infraestructura, no el codi nou: **no es desfà res** (les dades es conserven), l'API queda aturada i el job falla dient-te que corregeixis el secret o la variable i tornis a executar el CD.
   - Si respon, la causa és el codi nou o les seves migracions i el rollback continua.
   - Encara que respongui, si els noms de variable del `.env` difereixen dels del darrer desplegament bo (`.deployed-env`, només noms), tampoc es desfà res: una variable nova que falta o és errònia fa fallar la versió nova però no la sonda. L'API queda aturada i el job falla dient que revisis els secrets i les variables. Sense `.deployed-env` (primer desplegament després d'aquesta comprovació) es considera que han canviat, que és el cas segur.
3. Primer es fa una còpia de la base de dades (vegeu *Còpies de seguretat de la base de dades*); si falla, no es desfà res i l'API queda aturada. Després es desfan les migracions d'Alembic fins a la revisió de la imatge anterior (`alembic downgrade`, executat amb la imatge nova, que és la que té les migracions noves).
4. S'arrenca la imatge anterior amb normalitat i es torna a comprovar el healthcheck.
5. El job **sempre acaba en error**, encara que el rollback hagi funcionat.

La sonda corre en un contenidor temporal anomenat `perseida-probe`, amb el planificador desactivat (`SCHEDULER_ENABLED=false`), i espera fins a `PROBE_TIMEOUT` segons (60 per defecte); acaba abans si el contenidor surt. Si la sonda ni tan sols es pot crear (per exemple, la imatge anterior ja no és al servidor i no es pot baixar), tampoc es desfà res i el job falla dient-ho. Un bloqueig (`/opt/perseida/.deploy.lock`, amb `flock`) evita que un `--rollback` manual coincideixi amb un desplegament; sense `flock` l'script només avisa i continua. Abans d'arrencar una versió nova, el script en desa el tag a `.attempted-tag`; s'esborra quan un desplegament o un rollback acaben bé. Si el CD deixa l'API aturada sense desfer res (configuració, sonda que no es pot crear o noms de variable canviats), l'esquema pot ser més nou que `.deployed-tag`, perquè la imatge nova ja ha aplicat les seves migracions. Tens dues sortides: corregir el secret o la variable i tornar a executar el CD, o tornar a la versió anterior amb `./deploy.sh --rollback <tag-anterior>`, que desfà les migracions amb la imatge de `.attempted-tag` (la que les coneix) i, per tant, n'esborra les dades.

El rollback restaura la imatge i l'esquema de la base de dades, **no el `.env`**: ja s'ha reescrit amb els secrets i variables actuals (per tant, el primer desplegament després que `GOOGLE_CLIENT_ID` passés a `GOOGLE_CLIENT_IDS` tampoc pot fer rollback a una imatge anterior a aquest canvi). Si un desplegament falla per un valor erroni (per exemple una clau), la sonda ho detecta, perquè la imatge anterior falla igual: no es desfà res; cal corregir el secret o la variable i tornar a executar el CD. El healthcheck comprova PostgreSQL (`SELECT 1`) i Redis (`PING`) amb un límit de 2 s cadascun (TG-49): si PostgreSQL és caigut, `status` és `down`, així que, a partir del desplegament següent al que porta TG-49 (la sonda arrenca la imatge anterior), una base de dades caiguda també fa fallar la sonda i no es desfà res; Redis caigut només marca `components.redis` com a `down`, perquè només és cache. El primer desplegament no té versió anterior, així que només falla. Els logs dels contenidors no es mostren al workflow (són públics); es llegeixen al servidor amb `docker compose logs api`.

### Rollback manual a una versió concreta

```bash
ssh -p <port> <usuari>@<host>
cd /opt/perseida
cat .deployed-tag                                          # versió que corre ara
docker images ghcr.io/pes2627q1-21-gei-upc/perseida-api    # versions que encara són al servidor
./deploy.sh --rollback sha-a1b2c3d
```

Si la imatge de destí ja no és al servidor, cal fer abans `docker login ghcr.io -u <usuari-github>` amb un token amb `read:packages`. L'script desfà les migracions fins a la revisió d'aquella versió amb la imatge de l'últim intent fallit (`.attempted-tag`) si n'hi ha, i si no amb la de `.deployed-tag`; l'arrenca, comprova el healthcheck, actualitza `.deployed-tag` i esborra `.attempted-tag`.

> **Avís sobre les dades:** desfer una migració elimina les taules i columnes que havia creat, amb les seves dades. Abans del downgrade, l'script fa una còpia de la base de dades (vegeu *Còpies de seguretat de la base de dades*) i, si falla, no desfà res; restaurar aquesta còpia és manual i les dades escrites després es perden. Tornar a una versió molt antiga només s'ha de fer sabent-ho.

### Còpies de seguretat de la base de dades

Abans que la imatge nova migri la base de dades, i abans de qualsevol `alembic downgrade`, `deploy.sh` executa `infra/scripts/backup-db.sh` (el CD el copia a `/opt/perseida/` al costat de `deploy.sh`), que fa un `pg_dump -Fc` de la base de dades de producció dins del contenidor `db`. Decisió i alternatives descartades: [ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md).

- **On:** `~/perseida/backups/` de l'usuari del desplegament, o el directori de `BACKUP_DIR`; ha de ser fora del volum `perseida_pgdata`. El directori es crea amb mode 700 i els fitxers amb 600.
- **Nom:** `perseida-<UTC AAAAMMDDTHHMMSSZ>-<git-sha sense el prefix sha->[-<revisió d'Alembic>].dump`. La revisió és la que tenia la base de dades quan es va fer la còpia.
- **Verificació:** el dump s'escriu a un fitxer temporal, no ha d'estar buit i ha de poder llegir-lo `pg_restore --list`; només llavors agafa el nom definitiu.
- **Rotació:** es conserven les `BACKUP_KEEP` més recents (5 per defecte) i s'esborren les altres, només després d'una còpia bona.
- **Quan es fa:**
  - Abans d'arrencar una versió nova, **només si hi ha migracions pendents**: la revisió actual de la base de dades (`alembic_version`) és diferent del `head` de la imatge nova. Si no es pot saber el `head`, la còpia es fa igualment.
  - **Sempre abans d'un `alembic downgrade`**: el rollback automàtic i `deploy.sh --rollback`. Si la còpia falla, el downgrade no s'executa; al rollback manual l'API no es toca (la còpia es fa abans d'aturar-la) i a l'automàtic ja estava aturada i hi queda.
- **Quan s'omet (amb un avís):** si no hi ha cap contenidor `db` o la taula `alembic_version` no existeix (base de dades buida, el primer desplegament). Si el contenidor `db` **existeix però està aturat**, o la revisió **no es pot llegir** (psql falla: connexió, recuperació, autenticació), no és una base de dades buida: la còpia falla (arrenca `db` i torna a executar el desplegament).
- **Si falla** (no es pot llegir la revisió, `pg_dump` surt amb error, el fitxer és buit, la verificació falla o no hi ha espai): el desplegament s'atura **abans d'arrencar la imatge nova**; no s'aplica cap migració, no es toca `.deployed-tag` i el job falla. Les còpies anteriors es conserven.
- **Variables:** `BACKUP_KEEP` és una variable de GitHub (`5`) que es renderitza al `.env`. `BACKUP_DIR` és opcional: crea una variable de GitHub `BACKUP_DIR` amb una **ruta absoluta** (el `~` no s'hi expandeix) i el CD la renderitza al `.env` a cada desplegament; sense ella (GitHub no admet variables buides) l'script usa el directori per defecte. No editis el `.env` del servidor a mà: cada desplegament el reescriu. `deploy.sh` només llegeix aquests dos noms del `.env`. L'script mai imprimeix contrasenyes ni contingut de la base de dades: els logs del workflow són públics.

Les còpies són a la mateixa VM: no protegeixen contra la pèrdua del servidor ni del seu disc. La restauració és manual (secció següent).

### Restaurar una còpia de seguretat

> **Això és manual, mai automàtic, i destructiu.** Res no restaura una còpia pel seu compte. Es fa a mà al servidor, sobre la base de dades de producció, que s'esborra i es torna a crear **buida** abans de restaurar: tot el que s'hi hagi escrit després de la còpia es perd. Fes-ho només quan sàpigues quina còpia vols.

Les còpies són fitxers `pg_dump -Fc` a `~/perseida/backups` (o `BACKUP_DIR`), amb el nom `perseida-<UTC>-<git-sha>-<revisió>.dump`: data, versió desplegada i revisió d'Alembic de l'esquema. La restauració s'ha provat en local amb Docker Compose (dump llegit del host per entrada estàndard, `pg_restore` al contenidor `db`): mateixes taules, mateix nombre de files i dades PostGIS intactes.

1. **Connecta't i tria la còpia** (`ls`), anotant la revisió del seu nom.
2. **Atura l'API**, perquè res no escrigui mentre es canvia la base de dades.
3. **Torna a crear la base de dades buida** (`dropdb --force` i `createdb`). Les credencials surten de l'entorn del contenidor `db` (`$POSTGRES_USER`, `$POSTGRES_DB`): no les escriguis mai.
4. **Restaura** amb `pg_restore --no-owner`, passant el dump per entrada estàndard.
5. **Verifica:** la revisió que imprimeix `psql` ha de ser la del nom del fitxer (mira també taules i files si pots).
6. **Arrenca l'API amb una imatge concreta i comprova el healthcheck:** `API_IMAGE_TAG=<tag> docker compose up -d api`, amb un tag la revisió d'Alembic del qual sigui igual o posterior a la del dump (el nom del fitxer porta el git-sha, així que `sha-<git-sha>` és la imatge que es desplegava, i la revisió). Sense `API_IMAGE_TAG`, Compose usa `latest`. L'entrypoint executa `alembic upgrade` en arrencar: amb una imatge més nova que la revisió del dump, actualitza l'esquema restaurat; amb una de més antiga **falla**, així que no facis servir mai una imatge anterior a la revisió del dump. **No** usis `deploy.sh --rollback` per restaurar: desfà migracions. Després, `docker compose ps api` ha d'acabar en `healthy` (el check del propi contenidor, el mateix que `GET /api/health`).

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

Per inspeccionar una còpia sense tocar producció, restaura-la en una altra base de dades (`createdb ... perseida_restore`, i el mateix `pg_restore` amb `-d perseida_restore`) i compara.

### Accés SSH de l'equip

La VM només accepta claus (l'accés per contrasenya està desactivat). Qui ja hi té accés afegeix la clau **pública** d'un company amb `infra/scripts/add-team-key.sh`: demana un nom i la clau pública, rebutja claus privades i claus RSA de menys de 3072 bits i l'afegeix a `authorized_keys` sense duplicar. La clau de desplegament (`SSH_PRIVATE_KEY`) és independent de les claus personals.

## Notificacions push (Firebase, TG-73)

L'API envia les notificacions push amb Firebase Cloud Messaging (FCM). Configuració manual, una sola vegada (no està automatitzada):

1. A la [consola de Firebase](https://console.firebase.google.com) crea un projecte i afegeix-hi una app **Android** amb el paquet `app.perseida`.
2. Baixa `google-services.json` dels ajustos de l'app. Només cal per compilar l'app Android (`android.googleServicesFile` a `frontend/app.json`); **no en facis mai commit** (està a `.gitignore`).
3. A *Configuració del projecte > Comptes de servei* genera una clau privada nova (un fitxer JSON). Passa-la a una sola línia (p. ex. `jq -c . clau.json`) i desa-la com a secret de GitHub `FCM_CREDENTIALS_JSON`. No en facis mai commit, no l'enganxis en cap xat ni l'escriguis al vault.
4. El `verify-config` de `cd.yml` exigeix el secret; `FCM_CREDENTIALS_JSON` és a `ENV_SECRET_ONLY`, així que només pot ser un secret, mai una variable.

Sense el secret (en local i a la CI) l'API arrenca igualment amb el push desactivat i ho registra una vegada.

## App Android (APK)

El workflow `.github/workflows/android-release.yml` compila, signa i publica l'APK ([ADR-0029](../obsidian_vault/decisions/0029-apk-android-a-github-releases-amb-obtainium.md)).

**Configuració de GitHub**, a l'environment `android-release` (restringit a `main` i als tags `v*.*.*`):

| Tipus | Nom |
|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_RELEASE_CERT_SHA1`, `GOOGLE_SERVICES_JSON_BASE64` |
| Variable | `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` |

**Crear una release:** després de fusionar la branca `release/*` a `main`, executa `git tag vX.Y.Z <commit de main>` i `git push origin vX.Y.Z`.

**Provar sense publicar:** només des de `main`, perquè l'environment `android-release` rebutja qualsevol altra branca. Actions → Android release → Run workflow, amb `main` seleccionada, una versió com `0.1.0-test` i `publish` desactivat. L'APK queda com a artifact.

**Si es perd la keystore:** les versions noves no es podran instal·lar a sobre de les antigues. Cal generar-ne una de nova, registrar-ne l'SHA-1 al client OAuth d'Android de Google Cloud, actualitzar els secrets i demanar a tothom que reinstal·li l'app.

## Configuració i secrets

- Els secrets i variables viuen a **Secrets and variables** de GitHub; el job de CD genera el `.env` al servidor. El `.env` **mai** es versiona; un `.env.example` sense valors fa de plantilla.
- Versions fixades: PostgreSQL 18 (+ PostGIS), Redis 8 i els models de moderació (revisions al [README del servei](moderation/README.md)).
- Només dos entorns: **local** (el mateix Docker Compose) i **producció** (Virtech). Sense staging.

## Estructura prevista

```
infra/
├── docker-compose.yml          # definicions base dels serveis i desplegament a producció
├── docker-compose.override.yml # override per a desenvolupament local (bind mount, ports dev)
├── .env.example
├── nginx-proxy-manager/        # configuració del proxy
├── moderation/                 # servei de moderació: codi, tests i Dockerfile
└── scripts/
    ├── deploy.sh                # s'executa al servidor: pull, còpia, up, healthcheck, rollback
    ├── backup-db.sh             # s'executa al servidor: pg_dump -Fc abans de migrar, amb rotació
    ├── render_env.py            # CD: comprova secrets/variables i renderitza el .env
    ├── add-team-key.sh          # afegeix la clau SSH pública d'un company a la VM
    └── test-backend-docker.sh   # validació local i smoke test de perseida-api
```

> **Estructura de Compose:** S'utilitza `docker-compose.override.yml` per a desenvolupament local (que Docker Compose fusiona automàticament) perquè a producció s'executi exclusivament `docker-compose.yml` (amb imatges de GHCR i sense ports interns exposats), evitant duplicar definicions de serveis.

## Validació i proves locals (imatge Docker del backend)

Per validar la construcció de la imatge, la seguretat del contenidor i l'estat funcional en local abans de pujar canvis:

```bash
# Suite completa: Hadolint + actionlint + build + seguretat + smoke test
./infra/scripts/test-backend-docker.sh

# O reutilitzant una imatge ja construïda (ex. perseida-api:local)
./infra/scripts/test-backend-docker.sh --image=perseida-api:local --skip-build
```

## Executar en local

```bash
cd infra
cp .env.example .env          # omple valors locals, mai facis commit del .env
docker compose up -d --build  # arrenca db, cache, api i reverse-proxy
docker compose ps             # comprova que estiguin en estat healthy
docker compose logs -f api    # segueix els logs de l'API amb recàrrega en calent
docker compose down           # atura els contenidors preservant els volums de dades
```

### Servei de fotos E2E (TG-924)

El Compose E2E fa servir el seu volum efímer `e2e_media`: un servei puntual `media-init` dona el volum buit a l'uid `1001` de l'API, que escriu a `/app/media`; el gateway munta el volum només en lectura a `/media` i serveix `/media/...`, com el proxy de producció. No fa servir mai el volum de producció `media_data`. Arrenca l'entorn a través del gateway:

```bash
docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
bash infra/scripts/test-e2e-media.sh
docker compose -f infra/docker-compose.e2e.yml ps
curl -i http://127.0.0.1:8000/api/health
# Fes servir el camí image_url que retorna l'API:
curl -i http://127.0.0.1:8000/media/posts/<uuid>.jpg
```

La prova d'integració escriu un fitxer de control amb l'API, comprova que Nginx el serveix i verifica que el muntatge del gateway és només de lectura. La CI l'executa amb els serveis E2E reals.

Si l'API accepta una publicació però el gateway no serveix `/media/`, la publicació i la foto continuen a la base de dades i al volum E2E; quan es restaura la ruta, la mateixa foto torna a estar disponible sense republicar. Aturar tot el gateway també talla l'accés a l'API en aquest Compose; per a una prova negativa, desactiva només la ruta estàtica de media i deixa actiu el proxy de l'API. En acabar, elimina els contenidors i volums efímers E2E:

```bash
docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans
```

Per a un Android connectat per USB, fes servir `adb reverse tcp:8000 tcp:8000` i compila l'app E2E amb `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`; els passos complets per al Pixel són a la [guia E2E](../obsidian_vault/guies/proves-e2e.md).

## Limitacions conegudes (assumides en un projecte acadèmic)

Sense escalat horitzontal; el servidor és un punt únic de fallada. Les úniques còpies són les que fa el CD abans de migrar o de desfer migracions ([ADR-0035](../obsidian_vault/decisions/0035-copies-de-seguretat-de-postgresql-al-cd.md)), a la mateixa VM: no hi ha còpies periòdiques ni fora del servidor.

## Relacionat

[Backend](../backend/README.ca.md) · [Frontend](../frontend/README.ca.md) · [Obsidian vault](../obsidian_vault/README.ca.md)

## nginx-proxy-manager

nginx-proxy-manager (NPM) desa els *proxy hosts* i els certificats a la seva pròpia base de dades (el volum `npm_data`), així que no es poden versionar: aquests passos serveixen per recrear-los. La configuració avançada de nginx sí que es versiona, a `nginx-proxy-manager/`.

Un sol *proxy host* ho serveix tot des del mateix origen:

| Camí | Qui el serveix |
|---|---|
| `/api/...` | `api:8000` (API REST; comprovació de salut a `/api/health`) |
| `/api/ws` | `api:8000` amb l'upgrade de WebSocket (xat, TG-63) |
| `/api/events` i `/api/events/` | `api:8000` amb un límit de peticions compartit (endpoints públics per a Spotwise, TG-351, TG-643) |
| `/media/` | El mateix NPM, des del volum `media_data` (multimèdia dels usuaris) |
| `/admin/` | El mateix NPM, des del volum `admin_dist` (SPA del panell d'administració) |
| `/`, `/privacy`, `/terms` | El mateix NPM, des de `nginx-proxy-manager/public` (pàgines públiques per a Google Auth Platform, TG-343) |

### Ports i panell

| | Local | Producció (Virtech) |
|---|---|---|
| HTTP / HTTPS | `80` / `443` | `HTTP_PORT=8080` / `HTTPS_PORT=8081`, accessibles des de fora com a `40430` / `40431` pel NAT de la UPC |
| URL pública | `https://perseida.localhost` | `https://perseida.duckdns.org:40431` |
| Panell (port `81`) | `http://127.0.0.1:81` | Túnel SSH: `ssh -L 8181:localhost:81 -p <SSH_PORT> <SSH_USER>@<SSH_HOST>` i després `http://localhost:8181` |

El panell només escolta a `127.0.0.1`, mai des de fora. El primer cop que hi entris, canvia el correu i la contrasenya d'administrador per defecte; la contrasenya no s'escriu mai al repositori. Les variables de ports són a [Desplegament a producció (CD)](#desplegament-a-producció-cd); aquesta configuració no n'afegeix cap de nova.

> A producció, *Force SSL* redirigeix `http://…:40430` a `https://…` pel port 443, que el NAT no obre. Fes servir directament la URL HTTPS amb el port `40431`.

### Certificat

- **Producció:** *SSL Certificates → Add SSL Certificate → Let's Encrypt*, domini `perseida.duckdns.org`, *Use a DNS Challenge*, proveïdor *DuckDNS*, credencials `dns_duckdns_token=<token>`. El token només s'escriu al panell, mai al repositori, a Taiga ni a GitHub. Cal el repte DNS perquè Let's Encrypt no arriba al port 80 a través del NAT. És la tasca #326 de TG-89 a Taiga.
- **Local:** NPM no pot crear un certificat autosignat. Genera'n un fora del repositori i puja'l com a *Custom*:

  ```bash
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=perseida.localhost" -addext "subjectAltName=DNS:perseida.localhost" -keyout perseida.localhost.key -out perseida.localhost.crt
  ```

### Proxy host

*Hosts → Proxy Hosts → Add Proxy Host*:

1. **Details:** domini `perseida.duckdns.org` (en local, `perseida.localhost`; no `localhost`, que NPM ja es reserva al port 443 i hi rebutja el *handshake* TLS), esquema `http`, *forward hostname* `api`, *forward port* `8000`. Activa *Block Common Exploits* i *Websockets Support*; deixa *Cache Assets* desactivat.
2. **SSL:** el certificat d'abans, amb *Force SSL* i *HTTP/2 Support*. Deixa desactivada l'opció *HSTS* d'NPM, perquè ja l'envia `security-headers.conf`.
3. **Advanced:** deixa-la buida. `nginx-proxy-manager/security-headers.conf`, `static.conf`, `websocket.conf` i `rate-limit.conf` els instal·la el CD (issue #819): `infra/scripts/install-npm-advanced.sh` els uneix, en aquest ordre, a `/data/nginx/custom/server_proxy.conf`, que NPM inclou al final del `server` de cada proxy host. Abans fa `nginx -t`: si nginx els rebutja, torna a posar la versió anterior, no recarrega i el pas del CD falla amb el motiu, de manera que el proxy continua servint el que tenia. En local, després de crear el host: `cd infra && sh scripts/install-npm-advanced.sh nginx-proxy-manager`.
   No enganxis mai aquests fitxers també a *Advanced*: cada `location` hi sortiria dues vegades i nginx rebutjaria la configuració. **Migració (un sol cop):** el primer desplegament que porti #819 falla al pas «Instal·lar la configuració avançada del proxy host» perquè *Advanced* encara té els blocs; producció no canvia. Llavors buida *Advanced*, desa i, de seguida, executa `cd /opt/perseida && sh install-npm-advanced.sh nginx-proxy-manager` al servidor (el CD ja hi ha copiat els fitxers), o torna a llançar el job del CD. Comprova que `curl.exe -s -o NUL -w "%{http_code}" https://perseida.duckdns.org:40431/api/events` respon `200`, no `301` (TG-670).
4. **Comprova-ho** (en local, amb `-k` perquè el certificat és autosignat):

   ```bash
   curl -kI http://perseida.localhost/            # 301 cap a https
   curl -k https://perseida.localhost/api/health  # 200 de l'API
   curl -kI https://perseida.localhost/admin/     # index.html de la SPA, amb la seva CSP
   curl -kI https://perseida.localhost/media/<fitxer>
   ```

   L'endpoint del xat `/api/ws` ja existeix (TG-63, ADR-0030). El *handshake* ha de respondre `101 Switching Protocols` (un `404` voldria dir que la imatge `api` no té cap llibreria de WebSocket o que falta el `location`):

   ```bash
   curl -k -i -N --http1.1 --max-time 3 https://perseida.localhost/api/ws      -H "Connection: Upgrade" -H "Upgrade: websocket"      -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
   # HTTP/1.1 101 Switching Protocols  (curl then waits until --max-time)
   ```

   Un client real (p. ex. `wscat -n -c wss://perseida.localhost/api/ws`) ha d'enviar després, com a primer frame, `{"type":"auth","token":"<access token>"}`: el servidor tanca amb el codi 4401 si aquest frame no arriba en `WS_AUTH_TIMEOUT_SECONDS` (per defecte 10) o el token no és vàlid. Un cop autenticat, el servidor envia un `ping` cada `WS_HEARTBEAT_SECONDS` (per defecte 30). Totes dues són variables opcionals d'`api` (són a `.env.example`), igual que `WS_MAX_ROOMS` (per defecte 20), `WS_MAX_FRAME_BYTES` (per defecte 65536) i `WS_SEND_TIMEOUT_SECONDS` (per defecte 5) i `WS_MAX_CONNECTIONS_PER_USER` (per defecte 3). El *heartbeat* ha de ser molt menor que `proxy_read_timeout` (3600 s a `websocket.conf`) perquè el proxy no vegi mai la connexió com a inactiva.

### Límit de peticions

Els endpoints públics d'esdeveniments (`/api/events` i `/api/events/`, TG-351 i TG-51) conserven el límit compartit de 600 peticions per minut i ràfega de 100. Els endpoints `/api/asteroids` mantenen el seu comptador propi `asteroids_per_ip`, perquè les designacions noves criden JPL. El NAT de la UPC fa que aquests límits d'entrada d'Nginx siguin compartits per tots els clients; les peticions que el superen reben `429` en problem+json amb `RATE_LIMITED`, `instance` i `Retry-After: 1`. El detall d'esdeveniment (`/api/events/{id}/details`, TG-55) manté aquest límit general. El sostre de sortida de l'USNO és provisional i per procés: 30 crides per minut amb ràfega de 5, compartit entre els clients i sense dependre de la IP, `lat` o `lon`; no hi ha cap quota numèrica oficial publicada i les peticions resoltes des de la cache no consumeixen crides. NPM desactiva els logs d'accés i d'error a la ubicació `/api/events` perquè els logs per defecte inclouen l'URI completa; això també suprimeix els diagnòstics d'error d'NPM per aquestes rutes. `rate-limit.conf` l'instal·la el CD amb la resta de la configuració avançada (issue #819, vegeu *Proxy host*).

Seguir i deixar de seguir (`POST` i `DELETE` de `/api/users/{id}/follow`, TG-62) tenen el seu límit: zona `follow_per_ip` (10 peticions per segon, ràfega de 100, la mateixa clau que les altres) i el mateix 429 problem+json amb `RATE_LIMITED` i `Retry-After: 1`. La `location` és una regex ancorada a aquest camí, de manera que el perfil i les llistes de seguidors i seguits no queden dins del límit.

- La zona (`limit_req_zone`) ha d'anar al bloc `http` de nginx, on la pestanya *Advanced* no arriba. És a `nginx-proxy-manager/http_top.conf`, que el Compose munta a `/data/nginx/custom/http_top.conf` (no en només lectura: en arrencar, NPM fa `chown` de tot `/data` i falla amb un fitxer de només lectura) (NPM l'inclou) i el CD copia a `/opt/perseida/nginx-proxy-manager/` amb `infra/scripts/install-http-top.sh`: NPM fa el fitxer de root en arrencar, així que l'script l'escriu amb un contenidor d'un sol ús de la imatge d'NPM (estigui el proxy en marxa o no) quan l'usuari del desplegament ja no el pot sobreescriure (hotfix 0.2.2).
- La ubicació que l'aplica és `nginx-proxy-manager/rate-limit.conf` (la instal·la el CD a `server_proxy.conf`). Fa servir les zones i els map `$events_problem_instance` i `$asteroids_problem_instance`, tots definits a `http_top.conf`.

> **L'ordre importa.** `rate-limit.conf` necessita la zona i el map d'`http_top.conf`. Si no hi són, nginx no arrenca i cau tot el proxy host.
>
> - **Per activar-lo:** no cal fer res a mà: el CD copia `http_top.conf` i recarrega nginx abans d'instal·lar `rate-limit.conf`.
> - **Per retirar-lo** (o abans d'un revert que tregui el muntatge d'`http_top.conf`): primer desplega sense els `location` de `rate-limit.conf` (el CD instal·la la resta), i només després treu el muntatge.
> - **Si canvia la clau de la zona** (`$binary_remote_addr` → `$realip_remote_addr` a TG-643, o el revert d'aquest canvi): el reload no l'aplica. nginx rebutja una zona viva amb una clau diferent (`limit_req "events_per_ip" uses the "..." key while previously it used the "..." key`) i es queda amb la configuració antiga, però el pas del CD surt verd igualment: `nginx -t` no compara amb la zona viva i `nginx -s reload` només envia el senyal. Tampoc s'aplica cap desat d'*Advanced* fins que no es reinicia. Després d'aquest desplegament cal reiniciar el proxy (uns segons de tall): `cd /opt/perseida && docker compose restart reverse-proxy`. Comprova-ho amb `docker compose exec reverse-proxy nginx -T | grep limit_req_zone` (mostra el fitxer, no la zona viva, per això cal el reinici), mira que `docker compose logs reverse-proxy` no tingui aquest error, i només després torna a executar `sh install-npm-advanced.sh nginx-proxy-manager`.

- `docker compose up` no recrea el proxy si només canvia el contingut d'`http_top.conf`, així que el CD valida i recarrega nginx després de cada desplegament (`nginx -t && nginx -s reload`). En local: `docker compose exec reverse-proxy nginx -s reload`.
- Test: `bash infra/scripts/test-rate-limit.sh` (cal Docker; l'executa el job `proxy` de la CI). `bash infra/scripts/test-npm-startup.sh` arrenca la imatge real d'NPM amb el muntatge d'`http_top.conf` del Compose i comprova que s'aixeca i carrega la zona, i que amb un muntatge de només lectura falla (regressió del hotfix 0.2.1). `bash infra/scripts/test-npm-advanced.sh` comprova amb la imatge real d'NPM que `install-npm-advanced.sh` instal·la la configuració sense duplicar-la i que no n'aplica una que nginx rebutgi o que xoqui amb la pestanya *Advanced* (issue #819).
- El límit compta l'adreça de la connexió TCP (`$realip_remote_addr`), no la de `$remote_addr`: NPM es fia de la capçalera `X-Real-IP` quan la petició arriba d'una xarxa privada, i a producció totes hi arriben (NAT de la UPC), així que un client podria triar-se la clau. El test ho comprova amb una `X-Real-IP` falsa a cada petició (TG-643).

### Pàgines públiques (Google Auth Platform)

Per publicar la pantalla d'inici de sessió com a *In production*, Google demana una pàgina principal, una política de privacitat i unes condicions del servei, totes públiques (TG-343). Són HTML estàtic a `nginx-proxy-manager/public/` (català, castellà i anglès a cada pàgina, sense scripts), que el Compose munta de només lectura a `/public` i el CD copia a `/opt/perseida/nginx-proxy-manager/public/`. `static.conf` les serveix a `/`, `/privacy` i `/terms` (coincidència exacta: la resta de camins continuen anant a l'API) amb una CSP sense scripts.

- **Després del primer desplegament que les porti**, comprova (el CD instal·la el `static.conf` nou):

  ```bash
  curl -sI https://perseida.duckdns.org:40431/ | head -1          # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/privacy | head -1   # HTTP/2 200
  curl -sI https://perseida.duckdns.org:40431/terms | head -1     # HTTP/2 200
  ```

- Per canviar el text n'hi ha prou amb desplegar: nginx llegeix els fitxers a cada petició.
- Test: `bash infra/scripts/test-public-pages.sh` (cal Docker; l'executa el job `proxy` de la CI).

**Esborrar un compte a petició** (la política de privacitat el promet en 30 dies com a màxim). Encara no hi ha cap endpoint: els comptes s'esborren de manera lògica (`deleted_at`) i diverses taules apunten a `users` amb `RESTRICT`. Al servidor, amb el correu de la petició:

```bash
cd /opt/perseida
# 1. Identificador de Google (clau de la sessió a Redis) i id de l'usuari.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -c "SELECT u.id, i.subject FROM users u JOIN user_identities i ON i.user_id = u.id WHERE u.email = '<correu>';"
# 2. Imatges de les seves publicacions (TG-96): la cascada del pas 3 esborra les files, no els fitxers que
#    NPM serveix en públic des de media_data, així que primer en desem els camins (posts/<uuid>.jpg).
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -At -c "SELECT image_path FROM posts WHERE user_id = '<id>' AND image_path IS NOT NULL;" > deleted-images.txt
# 3. Primer les files amb RESTRICT; esborrar l'usuari esborra en cascada publicacions, missatges, subscripcions i respostes del quiz.
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh -v ON_ERROR_STOP=1 -c "BEGIN; DELETE FROM user_achievements WHERE user_id = '<id>'; DELETE FROM daily_streaks WHERE user_id = '<id>'; DELETE FROM outings WHERE author_id = '<id>'; DELETE FROM user_identities WHERE user_id = '<id>'; DELETE FROM users WHERE id = '<id>'; COMMIT;"
# 4. Sessions: els membres de user_sessions:<subject> són <sid>:<tipus>:<jti> i les claus, session:<tipus>:<jti>.
docker compose exec cache sh -c 'for m in $(redis-cli SMEMBERS user_sessions:<subject>); do redis-cli DEL "session:${m#*:}"; done; redis-cli DEL user_sessions:<subject>'
# 5. Els fitxers d'imatge del pas 2 (els va escriure l'usuari de l'API, que els pot esborrar).
#    deleted-images.txt sempre conserva les rutes que queden per esborrar: només se substitueix, per
#    les que han fallat, quan el bucle ha recorregut tota la llista. Si `exec` falla o s'interromp, la
#    llista queda sencera (esborrar un fitxer que ja no hi és no és cap error). Si la línia acaba amb
#    error, torna-la a executar fins que acabi sense error i deleted-images.txt ja no hi sigui.
docker compose exec -T api sh -c 'while read -r p; do rm -f "/app/media/$p" || echo "$p"; done' < deleted-images.txt > pending-images.tmp && mv pending-images.tmp deleted-images.txt && [ ! -s deleted-images.txt ] && rm deleted-images.txt
```

Després, respon la petició des del correu d'equip.

**Consola de Google Cloud** (algú amb accés al projecte; no ho fa el CD):

1. *Search Console*: la propietat `https://perseida.duckdns.org:40431/` (prefix d'URL) es verifica amb el mètode *etiqueta HTML*; l'etiqueta ja és a `index.html`. Prem *Verifica* quan les pàgines estiguin desplegades.
2. *Google Auth Platform → Branding*: nom de l'app `Perseida`, correu d'assistència i de contacte del desenvolupador (el correu d'equip, `perseida.fib@gmail.com`), *Application home page* `https://perseida.duckdns.org:40431/`, *privacy policy* `…/privacy`, *terms of service* `…/terms` i domini autoritzat `perseida.duckdns.org` (ja hi és). **Sense logo**: activa la verificació de marca.
3. *Audience → Publish app*: l'estat passa a *In production*. Amb els àmbits `openid`, `email` i `profile`, Google no demana verificació.
4. Inicia sessió a l'app amb un compte de Google que no sigui usuari de test.

### Imatges de les publicacions (TG-96)

L'API desa les imatges de les publicacions al volum `media_data` (`/app/media/posts/`), i NPM les serveix a `/media/posts/...` amb les capçaleres de `static.conf`. NPM accepta cossos de fins a 2000 MB (el seu `nginx.conf`); `security-headers.conf` ho rebaixa a 6 MB (`client_max_body_size`: una imatge de 5 MB i el seu text), de manera que una pujada més gran rep `413` del proxy abans d'arribar a l'API, amb el mateix problem+json i el mateix codi que l'API (`IMAGE_TOO_LARGE`). La `location` de /api/events de `rate-limit.conf` repeteix aquest `error_page`, perquè nginx descarta els heretats en una `location` que en té de propis.

- El CD instal·la alhora els `security-headers.conf` i `rate-limit.conf` nous (issue #819): el segon fa servir la `location` del 413 del primer.
- **Després del primer desplegament que ho porti**, dona el volum a l'usuari de l'API, una sola vegada. La imatge crea `/app/media` de l'`appuser` (uid 1001) i un volum nou n'hereta el propietari, però `perseida_media_data` ja existeix des de TG-89 i pot ser de root:

     ```bash
     cd /opt/perseida
     docker compose exec -u 0 api chown 1001:1001 /app/media
     docker compose exec api sh -c 'touch /app/media/.w && rm /app/media/.w'   # sense error: l'API hi pot escriure
     ```

- **Comprovació:** publica una publicació amb imatge des de l'app i obre'n la `image_url`; un cos de més de 6 MB respon `413` amb `"code":"IMAGE_TOO_LARGE"`.
- **Test:** `bash infra/scripts/test-upload-size.sh` (cal Docker; l'executa el job `proxy` de la CI).

### Panell d'administració (TG-77)

El CD compila el panell i el deixa al volum `admin_dist`; no es fa res a mà.

1. El job `admin-bundle` de `.github/workflows/cd.yml` executa `expo export --platform web` a `frontend/`, amb `EXPO_PUBLIC_API_BASE_URL` i `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: variables públiques (mai secrets) de l'environment `production` de GitHub: les de l'APK viuen a `android-release` i aquí no es resolen, així que cal definir-les també a `production`. `frontend/app.json` té `experiments.baseUrl: "/admin"`, així que tots els fitxers es demanen sota `/admin/`. Si no hi ha `index.html`, o els fitxers no es demanen sota `/admin/`, el job falla i **no es desplega res**.
2. El job `deploy`, després de `deploy.sh` i de recarregar el proxy (si el panell falla, la configuració del proxy ja s'ha aplicat), envia el paquet per SSH a `install-admin-dist.sh`. L'extreu a una carpeta temporal del volum i canvia el contingut d'un cop, amb un contenidor d'un sol ús de la mateixa imatge que el proxy (el proxy munta el volum només en lectura). L'API i el proxy no s'aturen. Un paquet dolent (que no és un `.tar.gz`, o sense `index.html`) es rebutja amb un missatge clar i es queda el panell que hi havia.
3. Comprova-ho després d'un desplegament: `curl -sI https://<host>/admin/` respon 200, i `curl -s https://<host>/admin/panel` torna el mateix `index.html` (el proxy hi cau per a les rutes de la SPA).

Test: `bash infra/scripts/test-admin-dist.sh` (cal Docker; la CI l'executa al job `proxy`). Fa servir un volum de prova i no toca mai el de producció.

### Base de dades local de l'app web (expo-sqlite, TG-66)

L'app guarda una base de dades SQLite local també a la web (React Native Web, el mateix paquet que el panell d'administració). `expo-sqlite` executa SQLite com a WebAssembly en un worker i necessita `SharedArrayBuffer`, així que la pàgina ha d'estar aïllada entre orígens. El bloc `location ^~ /admin/` de `nginx-proxy-manager/static.conf` hi afegeix:

- `Cross-Origin-Embedder-Policy: credentialless` (al costat del `Cross-Origin-Opener-Policy: same-origin` que ja hi era). `credentialless`, no `require-corp`: les imatges de tercers sense `Cross-Origin-Resource-Policy` (APOD, tessel·les del mapa, avatars de Google) es continuen carregant, només que sense galetes. Safari no suporta `credentialless`: allà la pàgina no queda aïllada.
- El login amb Google a la web és una redirecció sencera, no una finestra emergent (TG-849): amb COOP `same-origin`, la finestra perdria `window.opener` en passar per accounts.google.com. Google torna a `/admin/oauth/callback`, una ruta més de l'SPA amb les mateixes capçaleres.
- `'wasm-unsafe-eval'` a `script-src`: permet compilar WebAssembly; `eval()` continua bloquejat.
- `worker-src 'self' blob:`: amb la pàgina aïllada, Expo crea el worker d'expo-sqlite des d'un URL `blob:`, que `script-src` no permet; sense aquesta directiva la base no s'obre mai i no surt cap error. Només afecta els workers.
- Un `location ~* \.wasm$` niat que serveix els `.wasm` com a `application/wasm`: el `mime.types` de la imatge de NPM no té `wasm` i els enviaria com a `application/octet-stream`. Un `.wasm` que no és al paquet dona 404.
- `frame-src https://www.youtube.com`: l'únic host de vídeo de la pàgina de l'APOD (TG-832). `apod.nasa.gov` no s'hi permet: redirigeix a `science.nasa.gov`, que envia `X-Frame-Options: SAMEORIGIN` i no es pot emmarcar. Firefox no té iframes `credentialless`, així que en aquesta pàgina aïllada no pot mostrar el reproductor de YouTube: l'app mostra un enllaç que obre el vídeo en una pestanya nova (`ApodVideo.web.tsx`).

En desenvolupament, `frontend/metro.config.js` envia les mateixes dues capçaleres des del servidor de Metro i empaqueta els `.wasm` com a asset (documentació d'Expo, expo-sqlite, *Web setup*).

**Després del primer desplegament que ho porti**, torna a enganxar el `static.conf` nou a *Advanced* (substitueix la còpia vella, no n'afegeixis una segona) i comprova:

```bash
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -i '^cross-origin'
# Cross-Origin-Opener-Policy: same-origin
# Cross-Origin-Embedder-Policy: credentialless
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "script-src [^;]*"
# script-src 'self' 'wasm-unsafe-eval'
curl -sI https://perseida.duckdns.org:40431/admin/ | grep -io "worker-src [^;]*"
# worker-src 'self' blob:
curl -sI "https://perseida.duckdns.org:40431/admin/assets/<camí del .wasm al paquet>" | grep -i '^content-type'
# Content-Type: application/wasm
```

El camí del `.wasm` és al paquet (`find <paquet> -name '*.wasm'` després d'`expo export --platform web`). A la consola del navegador de `/admin/`, `crossOriginIsolated` ha de ser `true` (Chrome, Edge, Firefox).

Test: `bash infra/scripts/test-admin-headers.sh` (cal Docker; la CI l'executa al job `proxy`). Serveix un paquet de prova amb `static.conf` i el `mime.types` de la imatge de NPM.

### Volums

- `media_data` és compartit: `api` hi escriu la multimèdia dels usuaris i NPM el munta en lectura a `/media`.
- `admin_dist` conté el panell d'administració compilat (TG-77), muntat en lectura a `/admin`; el CD l'omple (vegeu «Panell d'administració»). Com `media_data`, és un volum nomenat: sobreviu a `docker compose down` i als redesplegaments, no depèn d'on sigui el repositori al servidor i NPM només el pot llegir.

## Capçaleres de seguretat

L'API envia les seves pròpies capçaleres de seguretat (`nosniff`, una `Content-Security-Policy` de `default-src 'none'`, `X-Frame-Options`, `Referrer-Policy`, `no-store` als endpoints d'autenticació i d'usuari, i HSTS quan la petició arriba per HTTPS). El TLS acaba a nginx-proxy-manager, així que el proxy afegeix HSTS i les polítiques de les dues coses que l'API no serveix: el panell d'administració (CSP estricta: cap script en línia ni de tercers) i els fitxers dels usuaris (`sandbox` i `nosniff`, perquè un fitxer pujat no pugui executar-se mai com a pàgina). Els blocs per enganxar, amb els motius, són a `nginx-proxy-manager/static.conf` (panell d'administració i fitxers dels usuaris, dins de les seves `location`) i `nginx-proxy-manager/security-headers.conf` (HSTS de l'API). Comprova'ls després de cada canvi amb `curl -sI https://<host>/` i la consola del navegador (una violació de la CSP hi queda registrada).

## Equip

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
