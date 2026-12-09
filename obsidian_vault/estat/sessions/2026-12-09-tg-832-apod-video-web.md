---
titol: "Sessió 2026-12-09 · TG-832 vídeo de l'APOD a la web"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-832"]
font: "Issue #832 de Taiga i comprovacions amb curl (09/12/2026)"
etiquetes: [sessio, apod, web]
---

# Sessió 2026-12-09 · TG-832 vídeo de l'APOD a la web

## Objectiu

Fer que el vídeo de l'APOD funcioni a la web aïllada de `/admin/` (COOP + COEP `credentialless`, TG-66), o que falli amb un missatge clar.

## Què s'ha fet

- Comprovat amb `curl`: `apod.nasa.gov` fa un 301 a `science.nasa.gov/apod/`, que envia `X-Frame-Options: SAMEORIGIN`. No es pot emmarcar ni normalitzar l'URL.
- `apod.nasa.gov` surt de `ALLOWED_VIDEO_HOSTS` i de `frame-src`; el comentari de l'allowlist ja apunta a `static.conf`.
- Si la pàgina és aïllada i el navegador no té iframes `credentialless` (Firefox), hi ha un botó que obre el vídeo en una pestanya nova (`apod.openVideo` a ca/es/en), amb el títol del vídeo al nom accessible.
- `test-admin-headers.sh` exigeix `frame-src https://www.youtube.com;` i cap `nasa.gov`.
- Backend sense canvis: el feed no porta vídeos i l'API passa l'URL tal qual.
- La prova manual va trobar un defecte de TG-66: `credentialless: ''` no arribava al DOM (React 19 l'elimina). Ara és `true`.
- La prova de l'autor a Firefox va mostrar que el botó obria `/embed/<id>` i YouTube donava l'error 153: ara obre `/watch?v=<id>`.
- Prova a Chrome amb l'API E2E efímera, el login de prova i l'export real servit per nginx amb el `static.conf`: YouTube carrega; sense `credentialless` (Firefox simulat) surt el botó, que obre YouTube en pestanya nova; un URL d'`apod.nasa.gov` mostra `apod.mediaError`.

## Decisions preses

- Treure `apod.nasa.gov` i no afegir `science.nasa.gov` (no es pot emmarcar). Aprovat per l'autor en aquesta sessió.
- Firefox: enllaç al vídeo, no només documentar-ho. Aprovat per l'autor.
- Cap ADR: és una correcció dins de la decisió de [[0011-client-offline-sqlite-last-write-wins]].

## Canvis al vault

- [[nginx-proxy-manager]] i [[frontend]]
- [[2026-12-09-tg-832-apod-nasa-gov-redirigeix-i-no-es-pot-emmarcar]]
- [[2026-12-09-tg-832-credentialless-buit-no-arriba-al-dom]]
- [[2026-12-09-tg-832-l-enllac-obre-la-pagina-d-incrustacio-de-youtube]]

## Pendent / següents passos

- [ ] Prova a Firefox real (a Chrome només s'ha simulat sense `credentialless`)
- [ ] Botó a 320 px amb zoom del 200 %
- [ ] PR, review i fusió

## US de Taiga

- TG-832
