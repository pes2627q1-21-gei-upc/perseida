---
titol: "Sessió 2026-12-06: review d'Oriol a les PR de TG-96 (#252 i #253)"
tipus: sessio
estat: vigent
data: "2026-12-06"
us: ["TG-96"]
font: "Reviews d'oorbea a les PR #252 i #253 (06/12/2026); decisions de Manel (06/12/2026)"
etiquetes: [sessio, sprint-3, publicacions, imatges, media, review, infra]
---

# Sessió 2026-12-06 · Review d'Oriol a les PR de TG-96

## Objectiu

Atendre els canvis demanats per Oriol (oorbea) a la PR #252 (backend i infra) i a la PR #253 (app, apilada), seguint [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]].

## Què s'ha fet

**PR #252**

- Fusió de `develop` (TG-76 i TG-663): conflictes a `pyproject.toml`, `uv.lock` i [[api]] resolts. Un sol head d'Alembic (`f1a96c3d2b40`).
- Formulari *multipart*: una part amb un nom que no sigui `text` o `image`, o una part repetida, dona 422 `VALIDATION_ERROR`. Abans es descartava i la publicació es creava sense la foto.
- 413 del proxy: `security-headers.conf` respon amb el problem+json de l'API (`IMAGE_TOO_LARGE`, `correlation_id` = `$request_id`). La `location` de `/api/events` de `rate-limit.conf` repeteix l'`error_page`, perquè nginx descarta els heretats quan una `location` en té de propis. `test-upload-size.sh` ara inclou `http_top.conf` i `rate-limit.conf`, i comprova el cos del 413.
- Esborrat d'un compte a petició (`infra/README*.md`): abans de l'esborrat en cascada, es desen els `image_path` de les publicacions i, al final, s'esborren els fitxers del volum. S'ha provat en local amb contenidors temporals.
- L'ADR-0044 torna a l'estat `proposada` fins que l'equip l'accepti a la PR.
- Sense canvis: les subtasques passen a Closed quan es fusiona la PR ([[definition-of-done]]).

**PR #253**

- Fusió de la branca del backend.
- El text del permís de fotos d'iOS (`NSPhotoLibraryUsageDescription`) es tradueix a ca, es i en: fitxers `frontend/locales/ios/<idioma>.json` a `expo.locales` i `CFBundleAllowMixedLocalizations`. A Android no s'hi afegeix res.
- Sense canvis: la CI només s'executa en les PR cap a `develop` o `main`, i `jest.config.js` ja ignora `scripts/`.

## Verificació

- Backend: ruff, mypy, lint-imports i bandit; 5.195 tests (amb integració) i 99,48 % de cobertura.
- Proxy: `test-upload-size.sh`, `test-rate-limit.sh`, `test-public-pages.sh` i `test-npm-startup.sh`.
- Frontend: lint, typecheck, `schema.d.ts` sense diferències, 4.378 tests de Jest i 16 dels scripts.

## Pendent

- Push i respostes a Oriol (només si Manel ho demana).
- Desplegament: s'han de tornar a enganxar alhora `security-headers.conf` i `rate-limit.conf`, perquè el segon fa servir la `location` del 413 del primer.
