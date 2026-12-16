---
titol: "Configuració avançada del proxy host desplegada pel CD a server_proxy.conf"
tipus: adr
estat: acceptada
data: "2026-12-05"
us: ["TG-819"]
font: "Issue TG-819 (proposada per Oriol a partir de TG-55, 02/12/2026); decisions de Manel (05/12/2026); plantilla /app/templates/proxy_host.conf de jc21/nginx-proxy-manager:2.12.3; infra/scripts/install-npm-advanced.sh i test-npm-advanced.sh"
etiquetes: [adr, nginx-proxy-manager, cd, infra, devops]
---

# ADR-0045 · Configuració avançada del proxy host desplegada pel CD a `server_proxy.conf`

## Context

La configuració avançada del *proxy host* (`security-headers.conf`, `static.conf`, `websocket.conf` i `rate-limit.conf`, a `infra/nginx-proxy-manager/`) s'enganxava a mà a la pestanya Advanced de [[nginx-proxy-manager]], que la desa a la seva base de dades. Cada canvi d'un d'aquests fitxers obligava a tornar-la a enganxar després del desplegament, i ha fallat diverses vegades:

- Un `rate-limit.conf` antic a producció feia que `GET /api/events` respongués 301 sense el port (TG-670).
- Un `location` repetit fa que nginx rebutgi la configuració i el host queda *Offline*.
- L'ordre importa: `rate-limit.conf` necessita les zones i els `map` d'`http_top.conf`, que sí que desplega el CD ([[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura|ADR-0043]], TG-55, ho va tornar a necessitar).

NPM 2.12.3 inclou `/data/nginx/custom/server_proxy.conf` al final del `server` de cada *proxy host* (`include /data/nginx/custom/server_proxy[.]conf;` a la seva plantilla), igual que `http_top.conf` al bloc `http`. Cap dels quatre fitxers defineix `location /`, així que no xoquen amb el `location /` que genera NPM.

## Decisió

El CD instal·la els quatre fitxers, units en aquest ordre, a `/data/nginx/custom/server_proxy.conf` amb `infra/scripts/install-npm-advanced.sh`, després de recarregar nginx amb el nou `http_top.conf`. El script hi posa la versió nova, fa `nginx -t` i, si nginx la rebutja, torna a posar l'anterior, no recarrega i falla amb el motiu; si l'accepta, `nginx -s reload`. La pestanya Advanced queda buida (decisió de Manel, 05/12/2026).

## Conseqüències

### Positives

- Un canvi a qualsevol dels quatre fitxers arriba a producció amb el desplegament, sense passos a mà.
- Sense credencials noves: el CD ja entra al servidor per SSH i escriu dins del contenidor amb `docker compose exec`.
- L'ordre respecte a `http_top.conf` és fix: primer la zona, després els `location`.
- Una configuració que nginx rebutja no s'aplica mai: el proxy continua servint la que tenia.
- El fitxer és al volum `npm_data`: sobreviu als reinicis i a les recreacions del contenidor.

### Negatives (assumides)

- Migració d'un sol cop: el primer desplegament falla en aquest pas perquè la pestanya Advanced encara té els blocs. Després cal buidar-la i tornar a executar el script; entre les dues accions el proxy serveix sense aquesta configuració uns segons.
- Si algú torna a enganxar els blocs a Advanced, NPM no ho podrà desar (nginx rebutja el `location` duplicat).
- `server_proxy.conf` s'aplica a tots els *proxy hosts*; ara només n'hi ha un.
- En local, després de crear el host, cal executar el script a mà (`cd infra && sh scripts/install-npm-advanced.sh nginx-proxy-manager`).

## Alternatives descartades

- API d'NPM (`PUT` del *proxy host* amb `advanced_config`): calien les credencials del panell com a secret de GitHub, gestionar tokens i fer el rollback a mà; és més fràgil i exposa credencials.
- Muntar `server_proxy.conf` amb el Compose com `http_top.conf`: NPM fa `chown` de `/data` en arrencar i el CD l'hauria d'escriure amb un contenidor d'un sol ús; tampoc permetia validar la versió nova abans de canviar-la.
- Deixar-ho manual i documentat: és el que ha fallat (TG-670).

## US de Taiga relacionades

- TG-819
- TG-670
- TG-55

## Enllaços

- [[nginx-proxy-manager]]
- [[0009-nginx-proxy-manager-serveix-media-i-spa-admin]]
- [[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions]]
- [[0026-produccio-per-ports-nat-amb-duckdns-i-certificat-dns-01]]
