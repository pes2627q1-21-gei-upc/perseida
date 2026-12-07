---
titol: "Sessió 2026-12-07: segona review d'Oriol a la PR #252 (TG-96)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-96"]
font: "Segona review d'oorbea a la PR #252 (07/12/2026); decisió de Manel (07/12/2026)"
etiquetes: [sessio, sprint-3, publicacions, imatges, media, review, infra]
---

# Sessió 2026-12-07 · Segona review d'Oriol a la PR #252

## Objectiu

Atendre els quatre comentaris de la segona review d'Oriol (oorbea) a la PR #252, seguint [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]. La PR #253 (app) i la #254 (TG-819) ja estaven aprovades.

## Què s'ha fet

- **Esborrar una publicació amb imatge:** ara s'esborra primer el fitxer i després la fila. Si el fitxer no es pot esborrar, la publicació es manté i la petició respon 503 `MEDIA_UNAVAILABLE`, de manera que tornar-ho a provar ho esborra tot. Abans, la imatge podia quedar pública sense cap fila que hi apuntés. Decisió de Manel: aquesta opció, i no una cua d'esborrats pendents. Queda recollit a l'ADR-0044, a [[api]] i a l'OpenAPI.
- **413 del proxy:** el cos porta `instance`, que és la ruta de la publicació (`/api/events/<uuid>/posts`) o `/`. Es calcula amb un `set` i un `if` dins de `location @request_too_large`, i no amb un `map` a `http_top.conf`, perquè `security-headers.conf` no depengui d'aquell fitxer. `test-upload-size.sh` comprova l'`instance` i que una ruta amb cometes no arriba al cos.
- **Catàleg de codis:** `IMAGE_TOO_LARGE` recull que el 413 del proxy també porta el codi.
- **Esborrat d'un compte (`infra/README*.md`):** abans, el bucle retornava l'estat de l'últim `rm`. Ara `deleted-images.txt` conserva sempre les rutes que queden per esborrar: només se substitueix per les que han fallat quan el bucle ha recorregut tota la llista. Si `exec` falla o s'interromp, la llista queda sencera i n'hi ha prou de tornar a executar la línia. Una primera versió (`> pending-images.txt`) la podia perdre si `exec` fallava abans del bucle: ho va trobar Oriol en una tercera review.

## Verificació

- Backend: ruff, mypy, lint-imports i bandit; 5.196 tests (amb integració), 99,46 % de cobertura i diff-cover del 98 %.
- Proxy: `test-upload-size.sh`, `test-rate-limit.sh`, `test-public-pages.sh`, `test-npm-startup.sh` i `test-admin-dist.sh`.
- Conflictes: la #252 entra neta a `develop` i la #253 entra neta sobre la #252. La #252 i la #254 xoquen a [[00-index]] i a [[nginx-proxy-manager]], perquè totes dues hi afegeixen una línia. Amb les dues fusionades, `test-npm-advanced.sh` passa.

## Pendent

- Mutation (mutmut) no s'ha executat en local (no funciona a Windows); el passa la CI.
- La segona PR que es fusioni entre la #252 i la #254 ha de resoldre aquells dos conflictes. Si entra la #254 abans, cal treure del README de la #252 el pas d'enganxar `security-headers.conf` i `rate-limit.conf` a «Advanced», perquè el CD ja els desplega.
