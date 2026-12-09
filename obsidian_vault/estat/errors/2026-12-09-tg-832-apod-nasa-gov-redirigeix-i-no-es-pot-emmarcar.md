---
titol: "TG-832: el vídeo de l'APOD d'apod.nasa.gov no es carrega a la web (redirecció i X-Frame-Options)"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-832"]
font: "Prova a Chrome de TG-66 (04/12/2026) i comprovació amb curl (09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/apod/components/ApodVideo.web.test.tsx (apod.nasa.gov) i infra/scripts/test-admin-headers.sh (frame-src)"
commit: "464ec4ae"
llico: cap
etiquetes: [error-testing]
---

# El vídeo d'`apod.nasa.gov` no es pot emmarcar a la web

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la web, un vídeo de l'APOD amb URL d'`apod.nasa.gov` deixa un marc buit: ni reproductor ni el text d'error. Es va veure a la prova a Chrome de TG-66, però ja passava abans.

## Causa

`apod.nasa.gov` respon amb un 301 a la portada `https://science.nasa.gov/apod/` (també per als `.mp4`), que envia `X-Frame-Options: SAMEORIGIN`. El host era a `ALLOWED_VIDEO_HOSTS` i a `frame-src`, de manera que l'iframe es creava, el navegador el bloquejava i `onError` no salta quan és una política la que bloqueja. A Firefox, a més, la pàgina aïllada (COEP `credentialless`) no pot mostrar l'embed de YouTube perquè no té iframes `credentialless`.

## Correcció

`apod.nasa.gov` surt de `ALLOWED_VIDEO_HOSTS` i de `frame-src`: un vídeo d'aquest host mostra el text d'error de sempre. Quan la pàgina és aïllada i el navegador no té iframes `credentialless`, hi ha un botó que obre el vídeo en una pestanya nova. El comentari de l'allowlist apuntava a `security-headers.conf`; ara apunta a `static.conf`.

## Test de regressió

- `ApodVideo.web.test.tsx`: l'URL d'`apod.nasa.gov` no s'emmarca i crida `onError`; el botó apareix només amb la pàgina aïllada i sense `credentialless`.
- `test-admin-headers.sh`: `frame-src https://www.youtube.com;` i cap `nasa.gov` a la CSP.

## Lliçó

Cap canvi de skills. Abans d'afegir un host a `frame-src`, comprova amb `curl -I` que no redirigeix i que no envia `X-Frame-Options` ni una `frame-ancestors` que el bloquegi.
