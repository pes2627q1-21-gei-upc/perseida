---
titol: "Sessió 2026-12-05: la configuració avançada del proxy host la desplega el CD (issue #819)"
tipus: sessio
estat: vigent
data: "2026-12-05"
us: ["TG-819"]
font: "Issue TG-819; decisions de Manel (05/12/2026); infra/scripts/install-npm-advanced.sh, infra/scripts/test-npm-advanced.sh, .github/workflows/cd.yml"
etiquetes: [sessio, sprint-3, nginx-proxy-manager, cd, infra, devops]
---

# Sessió 2026-12-05 · Configuració avançada del proxy host al CD (issue #819)

## Objectiu

Que un canvi a `security-headers.conf`, `static.conf`, `websocket.conf` o `rate-limit.conf` arribi a producció amb el CD, sense enganxar-lo a mà a la pestanya Advanced d'NPM.

## Què s'ha fet

- Comprovat a la imatge `jc21/nginx-proxy-manager:2.12.3` que la plantilla del *proxy host* inclou `/data/nginx/custom/server_proxy.conf` al final del `server`, i que cap dels quatre fitxers defineix `location /`.
- `infra/scripts/install-npm-advanced.sh`: uneix els quatre fitxers i els escriu dins del contenidor a `server_proxy.conf`; `nginx -t` i, si falla, torna a posar l'anterior sense recarregar i surt amb error (explica que cal buidar «Advanced» si és un `location` duplicat); si va bé, `nginx -s reload`.
- `cd.yml`: copia el script i els quatre fitxers a `/opt/perseida/` i, després de recarregar nginx amb `http_top.conf`, el pas «Instal·lar la configuració avançada del proxy host». El missatge del smoke test de `GET /api/events` ja no diu que s'enganxi res.
- `infra/scripts/test-npm-advanced.sh` al job `proxy` de la CI (en vermell abans del script, ADR-0028), amb la imatge real d'NPM i un *proxy host* com el de la plantilla: transició amb «Advanced» plena (falla i no toca res), instal·lació amb «Advanced» buida, idempotència i retorn a l'anterior amb una configuració trencada. `shellcheck` net.
- README d'`infra` (ca, es, en): pas «Advanced» buit, migració d'un sol cop i ordre del límit de peticions.

## Decisions preses

- [[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045]]: fitxer `server_proxy.conf` desplegat pel CD (no l'API d'NPM) i, a la transició, el CD comprova i falla sense tocar res (Manel, 05/12/2026). El número 0044 és de l'ADR de TG-96, encara a la PR #252.

## Canvis al vault

- [[0045-configuracio-avancada-de-npm-desplegada-pel-cd]] nova i a l'índex.
- [[nginx-proxy-manager]]: secció de la configuració avançada desplegada pel CD i fora els passos d'enganxar a «Advanced».

## Pendent / següents passos

- [ ] Primer desplegament a producció: el pas fallarà (Advanced encara plena); buidar «Advanced», desar i executar `cd /opt/perseida && sh install-npm-advanced.sh nginx-proxy-manager`. Comprovar `GET /api/events` → 200, `/admin/` i `/api/ws`.
- [ ] TG-96 (#252) diu al README d'`infra` que cal tornar a enganxar `security-headers.conf` a «Advanced»: la PR que es fusioni segona (aquesta o #252) ha de canviar-ho per «ho instal·la el CD».

## US de Taiga

- TG-819
