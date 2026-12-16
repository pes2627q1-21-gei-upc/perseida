---
titol: "Component: nginx-proxy-manager"
tipus: component
estat: vigent
data: "2026-12-15"
us: ["TG-85", "TG-37", "TG-89", "TG-96", "TG-38", "TG-63", "TG-351", "TG-643", "TG-51", "TG-343", "TG-77", "TG-55", "TG-819", "TG-66", "TG-924"]
font: "infra/README.md, memòria §3.4.1, incepció 2 §6; infra/docker-compose.yml (TG-37, TG-89); infra/nginx-proxy-manager/rate-limit.conf (TG-351, tasca #477); review de la PR #83 (16/11/2026); review de la PR #100 (17/11/2026); TG-51 (19/11/2026); review de la PR #129 (20/11/2026); TG-343 (22/11/2026); infra/nginx-proxy-manager/http_top.conf i rate-limit.conf (TG-55, 02/12/2026); TG-96 i ADR-0044 (client_max_body_size, 03/12/2026); issue TG-819 i ADR-0045 (configuració avançada desplegada pel CD, 05/12/2026); TG-66, tasques #787 i #788 i decisions de Raquel (04/12/2026); infra/docker-compose.e2e.yml i infra/e2e-nginx.conf (TG-924, 15/12/2026)"
etiquetes: [component, nginx-proxy-manager, proxy, tls]
---

# nginx-proxy-manager

## Responsabilitat

Punt d'entrada únic del sistema. Termina HTTPS/TLS (certificats gestionats), reenvia el trànsit a l'[[api]] (`proxy_pass`), gestiona l'upgrade de connexió perquè el WebSocket del xat travessi el proxy, i serveix directament els fitxers multimèdia dels usuaris (des del volum compartit) i el bundle estàtic del panell d'administració. També limita les peticions als endpoints públics d'esdeveniments (`/api/events/`) i d'asteroides (`/api/asteroids`). Així no s'exposen els contenidors interns ni cal un servei extern d'emmagatzematge d'objectes. No executa lògica de negoci.

## Tecnologia i versió

Nginx Proxy Manager amb la imatge oficial `jc21/nginx-proxy-manager:2.12.3` fixada al Docker Compose (`infra/docker-compose.yml`). Utilitza quatre volums amb nom: `npm_data` (`/data`) per a la configuració i SQLite, `npm_letsencrypt` (`/etc/letsencrypt`) per als certificats SSL, i en lectura `media_data` (`/media`, compartit amb l'[[api]]) i `admin_dist` (`/admin`, el panell d'administració compilat).

## Interfícies

- Qui el crida: l'app Android (HTTPS / WSS) i el navegador d'administració (SPA + REST), a `https://perseida.duckdns.org:40431` a producció.
- A qui crida: [[api]] (`proxy_pass`). Comparteix el volum de media amb l'API.
- Ports: publica `HTTP_PORT` i `HTTPS_PORT` (en local `80` i `443`; a producció `8080` i `8081`). El port d'administració `81` es publica només a `127.0.0.1`, tant en local com a producció (`infra/docker-compose.yml`, TG-89): no s'hi pot arribar des de fora, i a producció s'hi entra per túnel SSH (`ssh -L 8181:localhost:81 …`). Sense publicar-lo a `127.0.0.1`, el túnel no arribaria al contenidor.

> [!info] Producció a Virtech
> A Virtech no hi ha els ports 80 i 443 públics: es publiquen el `8080` i el `8081` (`40430` i `40431` des de fora) i el certificat s'obté amb el repte DNS-01 de DuckDNS ([[0026-produccio-per-ports-nat-amb-duckdns-i-certificat-dns-01]]).

Un sol *proxy host* cap a `api:8000` amb aquestes rutes: `/api/...` (API), `/api/ws` (WebSocket del xat), `/api/events` i `/api/events/...`, i `/api/asteroids/...` (API amb límit de peticions), `/media/`, `/admin/` i les pàgines públiques `/`, `/privacy` i `/terms` (els serveix el mateix NPM). Des de TG-96, `security-headers.conf` també fixa `client_max_body_size 6m` per al host: NPM deixa passar cossos de fins a 2.000 MB (el seu `nginx.conf`), i la pujada més gran que accepta l'API és una publicació amb una imatge de 5 MB ([[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]); ho prova `infra/scripts/test-upload-size.sh` al job `proxy` de la CI. Les imatges es desen a `media_data/posts/` i es serveixen a `/media/posts/...`. La configuració avançada es versiona a `infra/nginx-proxy-manager/` (`static.conf`, `websocket.conf`, `security-headers.conf`, `rate-limit.conf`) i la desplega el CD a `/data/nginx/custom/server_proxy.conf`, que NPM inclou al final del `server` del *proxy host*; la pestanya «Advanced» queda buida ([[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045]], TG-819). Els passos per recrear el host són a la secció «nginx-proxy-manager» del README d'`infra/`, perquè NPM desa els *proxy hosts* a la seva base de dades.

### Gateway de l'entorn E2E (TG-924)

`infra/docker-compose.e2e.yml` munta el volum efímer i separat `e2e_media` a `/app/media` per a l'API i a `/media:ro` per al gateway. El servei d'un sol ús `media-init` assigna el directori buit a l'uid 1001 de l'API abans d'arrencar-la, perquè Docker crea els volums buits com a root. `infra/e2e-nginx.conf` serveix `/media/...` amb `alias /media/` i les capçaleres de seguretat de la ruta de producció. El volum pertany al projecte Compose E2E i desapareix amb `docker compose -f infra/docker-compose.e2e.yml down --volumes`; no toca `media_data`. Perquè l'app pugui provar `/media/`, l'entorn s'ha d'aixecar amb el servei `gateway`. Si la ruta estàtica no existeix, l'API encara pot desar la publicació però la URL de la foto no respon; quan la ruta torna, el fitxer existent torna a estar accessible sense tornar a publicar.

## Configuració avançada desplegada pel CD (TG-819)

- `infra/scripts/install-npm-advanced.sh` uneix els quatre fitxers (capçaleres, estàtics, WebSocket i límit, en aquest ordre) i els escriu dins del contenidor a `server_proxy.conf`. Va després de la recàrrega que aplica `http_top.conf`, així que les zones i els `map` ja hi són.
- Fa `nginx -t` amb la versió nova: si nginx la rebutja, torna a posar l'anterior (o cap), no recarrega i el pas del CD falla amb el motiu; el proxy continua servint el que tenia. Si l'accepta, `nginx -s reload`. Tornar-lo a executar no duplica res.
- **Migració (un sol cop):** el primer desplegament falla en aquest pas perquè «Advanced» encara té els blocs (`location` duplicat). Cal buidar «Advanced», desar i executar de seguida `cd /opt/perseida && sh install-npm-advanced.sh nginx-proxy-manager`.
- Ho comprova `infra/scripts/test-npm-advanced.sh` al job `proxy` de la CI, amb la imatge real d'NPM: transició amb «Advanced» plena, instal·lació, idempotència i retorn a l'anterior.

## Pàgines públiques (TG-343)

Pàgina principal, política de privacitat i condicions del servei que Google demana per publicar l'app a Google Auth Platform ([[0008-google-oauth2-pkce-jwks-i-sessio-propia#Concreció (TG-343 · Publicació a Google Auth Platform)|ADR-0008]]).

- HTML estàtic a `infra/nginx-proxy-manager/public/` (`index.html`, `privacy.html`, `terms.html`), amb els tres idiomes a cada pàgina (seccions `lang="ca"`, `"es"` i `"en"` amb àncores) i sense scripts. La principal porta l'etiqueta de verificació de Search Console.
- El Compose munta la carpeta de només lectura a `/public` (fora de `/data`, així que el `chown` d'NPM no la toca) i el CD la copia a `/opt/perseida/nginx-proxy-manager/public/`.
- `static.conf` hi té tres `location =` (coincidència exacta: qualsevol altre camí, també `/index.html`, continua anant a l'API) amb `default_type` propi, `Cache-Control: no-cache` i una CSP `default-src 'none'; style-src 'unsafe-inline'`. Les capçaleres es repeteixen a cada bloc perquè un `add_header` dins d'un `location` anul·la els del `server`.
- Ho comprova `infra/scripts/test-public-pages.sh` al job `proxy` de la CI.

## Límit de peticions (TG-351)

- `/api/events` i tot el que penja de `/api/events/` admeten 600 peticions per minut (10 per segon) entre tots els clients, amb una ràfega de 100 servida de cop (decisió de Raquel, tasca #477; pujat des de 60 per minut i ràfega de 20 a TG-643). Per sobre, el proxy respon `429` en problem+json amb `code: RATE_LIMITED`, `instance` i `Retry-After: 1` ([[0018-errors-rfc-9457-amb-codis-estables]]), sense arribar a l'[[api]]. L'OpenAPI dels tres endpoints de lectura (`GET /api/events`, `/api/events/active` i `/api/events/upcoming`) i el de la subscripció (`PUT` i `DELETE /api/events/{event_id}/subscription`, TG-53) documenta aquest 429.
- `/api/asteroids` (TG-54) té el mateix límit en una zona pròpia, `asteroids_per_ip`, amb el seu `map` `$asteroids_problem_instance` i el mateix 429: així els esdeveniments i els asteroides no es gasten el comptador l'un a l'altre. El detall crida JPL per a cada designació nova i un 404 no es desa a la cache, per això no podia quedar sense límit (review de Raquel a la PR #205). En desplegar-ho, el CD instal·la primer `http_top.conf` i després `rate-limit.conf` (TG-819).
- **Fitxa amb ubicació (TG-55):** `GET /api/events/{id}/details?lat=..&lon=..` conserva el límit general `events_per_ip` de 600 per minut, compartit darrere del NAT de la UPC. No hi ha un límit Nginx basat en `lat`, `lon` ni en IP per a la quota de l'USNO: la query es pot duplicar/codificar i les persones comparteixen l'adreça del NAT. L'adaptador de l'USNO aplica un token bucket de sortida de 30 crides per minut amb ràfega de 5, compartit entre els clients del procés; les respostes de cache no consumeixen quota ([[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]).
- **Privadesa dels camins d'esdeveniments (TG-55):** NPM hereta un `access_log` que registra la URI completa i un `error_log` que pot registrar la línia de petició. `location ^~ /api/events` i `@events_rate_limited` desactiven els logs d'accés i d'error (`access_log off; error_log /dev/null emerg;`) i els missatges del `limit_req` no arriben al log heretat. Això també protegeix les peticions antigues `/api/events?lat=...&lon=...`. El cost és que NPM no conserva diagnòstics d'error per aquestes rutes; els logs de l'API continuen disponibles.
- **Ordre de desplegament:** primer `http_top.conf` i després `rate-limit.conf`; tots dos els instal·la el CD en aquest ordre ([[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045]]). Sense les zones generals, nginx no arrenca (mateixa regla que l'avís d'ordre d'activació, més avall).
- **Prova:** `infra/scripts/test-rate-limit.sh` comprova que set peticions de detall amb coordenades no activen un límit per query, que el límit general continua responent 429 quan s'esgota, i que els logs del proxy no contenen `lat`/`lon` ni les rutes d'esdeveniments.
- El bloc és `location ^~ /api/events`, sense barra final (TG-51): així el llistat filtrable `GET /api/events` comparteix el límit; amb `/api/events/` nginx hi responia un 301 cap a `/api/events/`.
- `instance` surt d'un `map` d'`http_top.conf`: el camí exacte per a `/api/events`, `/api/events/active` i `/api/events/upcoming`, i `/api/events/` per a qualsevol altre. nginx no escapa JSON, així que `$uri` mai entra al cos (review de la PR #83).
- La zona `limit_req_zone` ha d'anar al bloc `http`, on la pestanya «Advanced» no arriba: és a `http_top.conf`, que el Compose munta a `/data/nginx/custom/http_top.conf` (NPM l'inclou; sense `:ro`, perquè en arrencar NPM fa `chown` de tot `/data` i amb un fitxer de només lectura no arrenca, hotfix 0.2.1) i el CD copia al servidor amb `install-http-top.sh`, que l'escriu amb un contenidor d'un sol ús de la imatge d'NPM (estigui el proxy en marxa o no) si el `chown` d'arrencada l'ha fet de root (hotfix 0.2.2). La ubicació és a `rate-limit.conf`.
- Ho comprova `infra/scripts/test-rate-limit.sh`, al job `proxy` de la CI. `infra/scripts/test-npm-startup.sh` arrenca la imatge real d'NPM amb el muntatge del Compose (regressió del hotfix 0.2.1: amb `:ro`, NPM no arrencava); el job també s'executa quan canvia `infra/docker-compose.yml`.

> [!danger] Ordre d'activació i de retirada
> `rate-limit.conf` necessita la zona i el `map` d'`http_top.conf`; sense, nginx no arrenca i cau tot el proxy host. Per activar-lo no cal fer res a mà: el CD instal·la `http_top.conf` abans que `rate-limit.conf`. Per retirar-lo (o abans d'un revert que tregui el muntatge), primer es desplega sense els `location` de `rate-limit.conf` i després es treu el muntatge. Detall a la secció «Límit de peticions» del README d'`infra/`.
>
> **Si canvia la clau de la zona** (`$binary_remote_addr` → `$realip_remote_addr` a TG-643, o el revert d'aquest canvi), el reload no l'aplica. nginx rebutja la zona viva amb una clau diferent i es queda amb la configuració antiga. El pas del CD surt verd igualment, perquè `nginx -t` no compara amb la zona viva i `nginx -s reload` només envia el senyal. Després d'aquest desplegament cal `docker compose restart reverse-proxy` (uns segons de tall). Es comprova amb `nginx -T | grep limit_req_zone` i amb `docker compose logs reverse-proxy`, i només després es torna a executar `install-npm-advanced.sh` (decisió de Raquel, review de la PR #100).

> [!info] Tots els clients comparteixen el comptador (TG-643)
> A producció el NAT de la UPC (`nattech.fib.upc.edu`) fa SNAT: totes les peticions arriben a NPM amb la mateixa IP privada (`10.x`), comprovat al registre d'accessos el 17/11/2026. El límit és, per tant, un sol comptador per a tota l'app i per a Spotwise. Amb el límit inicial (60 per minut, ràfega de 20) unes 10 persones obrint el mapa alhora (2 peticions cadascuna) ja rebien 429; per això es va pujar a 600 per minut amb ràfega de 100 (decisió de Raquel, 17/11/2026). Si el NAT arribés a conservar la IP d'origen, es podria tornar a un límit per IP més estricte.
>
> Risc acceptat per Raquel (17/11/2026, review de la PR #100): un sol client a 10 peticions per segon sostingudes (un bucle de `curl` n'hi ha prou) gasta tot el comptador i deixa sense esdeveniments tota l'app i Spotwise. Darrere del NAT el proxy no pot distingir els clients, cap ús legítim s'hi acosta (el mapa fa unes 2 peticions per persona i Spotwise unes 2 per hora) i només afecta `/api/events/`: la resta de l'API continua disponible.

> [!warning] IP real del client
> NPM confia en `X-Real-IP` quan la petició arriba de `10/8`, `172.16/12` o `192.168/16`. El NAT de la UPC reescriu l'origen a una IP privada (vegeu el requadre anterior), així que amb `$remote_addr` com a clau un client podria enviar una `X-Real-IP` diferent a cada petició i saltar-se el límit. Per això la clau és `$realip_remote_addr`, l'adreça de la connexió, que no es pot falsejar (decisió de Raquel, 17/11/2026, TG-643). `test-rate-limit.sh` reprodueix la confiança d'NPM en `X-Real-IP` i ho comprova.

## Aïllament entre orígens per a expo-sqlite (TG-66)

A la web, `expo-sqlite` fa servir WASM i un worker amb `SharedArrayBuffer`, i això només funciona si la pàgina està aïllada (`crossOriginIsolated === true`). El bloc `location ^~ /admin/` de `static.conf` porta:

- `Cross-Origin-Opener-Policy: same-origin` i `Cross-Origin-Embedder-Policy: credentialless`. Només `same-origin` deixa la pàgina aïllada (`crossOriginIsolated`); per això el login amb Google a la web és una redirecció sencera i no una finestra emergent, que perdria `window.opener`. Google torna a `/admin/oauth/callback`, una ruta més de l'SPA amb les mateixes capçaleres (TG-849, [[2026-12-09-tg-849-coop-trenca-el-login-amb-google-a-la-web]]). Es fa servir `credentialless` i no `require-corp` perquè les imatges de l'APOD, les tessel·les del mapa i els avatars de Google no envien CORP (decisió de Raquel, 04/12/2026).
- A la CSP: `'wasm-unsafe-eval'` a `script-src` i `worker-src 'self' blob:`. Amb la pàgina aïllada, Expo crea el worker d'expo-sqlite des d'un `blob:`. Sense `worker-src`, la base es queda penjada sense cap error a la consola. Continua sense permetre cap script inline ni de tercers.
- `.wasm` es serveix com a `application/wasm`: el `mime.types` d'NPM 2.12.3 no el té.
- L'iframe de YouTube de l'APOD porta l'atribut `credentialless`, perquè YouTube no envia COEP.
- Safari no suporta `credentialless` i allà la pàgina no queda aïllada. L'app hi fa servir una cache en memòria i un avís (PR 2 de TG-66).
- `frame-src` només porta `https://www.youtube.com` (TG-832): `apod.nasa.gov` redirigeix a `science.nasa.gov`, que envia `X-Frame-Options: SAMEORIGIN`, i no es pot emmarcar. Firefox no té iframes `credentialless`: a la pàgina aïllada no pot mostrar el reproductor de YouTube i l'app hi posa un enllaç que obre el vídeo en una pestanya nova.
- Metro envia les mateixes capçaleres en desenvolupament (`frontend/metro.config.js`).
- El test és `infra/scripts/test-admin-headers.sh`, que fa servir nginx real a la CI.

> [!warning] Després del desplegament
> El CD instal·la `static.conf` ([[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045]]); «Advanced» queda buida. Fes les comprovacions `curl -sI` del README d'`infra/`.

## Configuració

Variables a `.env.example`: `HTTP_PORT`, `HTTPS_PORT` i `NPM_ADMIN_PORT`. El token de DuckDNS i la contrasenya del panell no van a cap fitxer: només al panell d'NPM.

## Decisions relacionades

- [[0009-nginx-proxy-manager-serveix-media-i-spa-admin]]
- [[0044-imatges-de-les-publicacions-al-volum-de-media]]
- [[0026-produccio-per-ports-nat-amb-duckdns-i-certificat-dns-01]]
- [[0002-docker-compose-en-lloc-de-kubernetes]]
- [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]
- [[0045-configuracio-avancada-de-npm-desplegada-pel-cd]]

## US de Taiga relacionades

- TG-37 (Docker Compose amb cinc serveis)
- TG-89 (nginx-proxy-manager)
- TG-96 (pujada de media: imatges de les publicacions, `client_max_body_size`)
- TG-351 (límit de peticions per IP als endpoints d'esdeveniments, tasca #477)
- TG-343 (pàgines públiques per a Google Auth Platform)
- TG-55 (límit de sortida a l'USNO i privadesa dels logs d'esdeveniments)
- TG-819 (configuració avançada del proxy host desplegada pel CD)

## Estat d'implementació

implementat (TG-89): en local i a producció. El panell d'administració el publica el CD (TG-77, tasca #589): el job `admin-bundle` de `.github/workflows/cd.yml` el compila amb `expo export --platform web` i, després de `deploy.sh` i de recarregar el proxy, `infra/scripts/install-admin-dist.sh` el deixa al volum `admin_dist` amb un contenidor d'un sol ús de la imatge d'NPM (el proxy munta el volum només en lectura), sense aturar ni l'API ni el proxy. Un paquet sense `index.html` es rebutja i es queda el panell anterior. Fins al primer desplegament amb aquest pas, `/admin/` dona 404 a producció. Detall a la secció «Panell d'administració» del README d'`infra/`.

`/api/ws` ja té endpoint (TG-63): amb `websocket.conf` el handshake arriba a l'API i dona `101 Switching Protocols`. El primer frame ha de ser `auth` i el `proxy_read_timeout` de 3600 s és molt superior al heartbeat de l'app (30 s). Vegeu [[0030-protocol-websocket-i-revocacio-per-pub-sub]].

> [!warning] El panell es serveix a `/admin/`
> L'export web d'Expo ha de tenir `experiments.baseUrl: "/admin"` a `frontend/app.json` (TG-77). Sense això, el paquet demana `/_expo/static/...` des de l'arrel, que va a l'API i dona 404.

## Enllaços

- [[arquitectura-fisica]], [[visio-general]], [[frontend]]
- [[api]], [[moderation]]
