---
titol: "Sessió 2026-12-14: l'APOD en l'idioma de l'app (TG-869)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-869"]
font: "Taiga: TG-869"
etiquetes: [sessio, backend, frontend, apod, i18n]
---

# Sessió 2026-12-14 · L'APOD en l'idioma de l'app (TG-869)

## Objectiu

Mostrar el títol i la descripció de l'APOD en català, castellà o anglès, amb la traducció desada a la cache.

## Què s'ha fet

- Decisió del traductor a [[0052-traduccio-de-l-apod-amb-libretranslate]]: LibreTranslate propi, opcional (perfil `translation`).
- Backend: port `ApodTranslator`, adaptador `LibreTranslateClient` (`POST /translate`, una crida per als dos textos), `TranslatorSettings` (`LIBRETRANSLATE_URL`, `LIBRETRANSLATE_TIMEOUT_SECONDS`, `LIBRETRANSLATE_API_KEY`) i `ApodService.get_apod(day, language)`, que desa l'APOD traduït a `apod:<data>:<idioma>` durant 30 dies.
- `GET /api/apod` accepta `lang` (ca, es o en); un idioma desconegut és 422. Si no es pot traduir, l'APOD arriba en anglès.
- Frontend: `getApodToday(lang)` i `useApodToday(lang)` amb una clau per idioma; la pantalla hi passa l'idioma de l'app.
- Infra: servei `libretranslate` a `infra/docker-compose.yml` i variables comentades als `.env.example`.

## Pendent

- Activar el perfil `translation` i `LIBRETRANSLATE_URL` al servidor (decisió de l'equip pels recursos).
