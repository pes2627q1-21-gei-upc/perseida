---
titol: "Sessió 2026-12-09: prova manual de TG-96 a la web i correcció de la foto"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-96"]
font: "Prova manual de Manel a la web (09/12/2026)"
etiquetes: [sessio, sprint-3, publicacions, imatges, web, prova-manual]
---

# Sessió 2026-12-09 · Prova manual de TG-96 a la web

## Objectiu

Provar a la web la foto de les publicacions (TG-96, [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]), ja a `develop`.

## Què s'ha fet

- **Entorn:** l'stack E2E (`infra/docker-compose.e2e.yml`, amb l'inici de sessió de prova) i, per a la prova, un nginx que serveix el volum de media a `/media/`, com fa nginx-proxy-manager a producció. Expo web contra aquesta API. Aquest muntatge no s'ha desat al repositori.
- **API:** una foto de 3000×2000 es desa reduïda a 2048×1365, en JPEG i sense EXIF, i se serveix a `/media/posts/<uuid>.jpg`.
- **Error trobat:** la foto petava en carregar-se a la web. Està corregit, amb el test en vermell abans: [[2026-12-09-tg-96-foto-peta-a-la-web]].

## Verificació

- Els 19 tests de `PostItem.test.tsx`, ESLint, Prettier i `tsc` passen.
- Comprovat a Chrome: la fitxa de l'esdeveniment mostra la publicació amb foto i ja no surt cap error.

## Pendent

- La prova al mòbil (Android).
