---
titol: "Component: libretranslate"
tipus: component
estat: vigent
data: "2026-12-15"
us: ["TG-869"]
font: "TG-869 i review de la PR #329 (15/12/2026); infra/docker-compose.yml, .github/workflows/cd.yml, backend/app/infrastructure/apod/libretranslate_client.py i backend/app/infrastructure/apod/config.py"
etiquetes: [component, libretranslate, traduccio, apod, i18n]
---

# libretranslate

## Responsabilitat

Tradueix el títol i l'explicació de l'APOD, que la NASA escriu en anglès, al català o al castellà ([[0052-traduccio-de-l-apod-amb-libretranslate]]). Només el crida l'[[api]]; el resultat es desa a [[redis]] 30 dies, així que tradueix com a molt un APOD per idioma i dia.

## Contenidor

- Imatge `libretranslate/libretranslate`, versió fixada a `infra/docker-compose.yml`; només carrega `en`, `ca` i `es` (`LT_LOAD_ONLY`).
- **Opcional:** perfil `translation` de Compose. Sense perfil no arrenca i l'APOD arriba en anglès.
- Xarxes `internal` (l'API hi arriba per `http://libretranslate:5000`) i `gateway` (baixa els models la primera vegada; es conserven al volum `libretranslate_models`).
- Límits: mitja CPU (la VM només en té una) i 1500 MiB.

## Contracte

`POST /translate` amb `{"q": [títol, explicació], "source": "en", "target": "ca"|"es", "format": "text"}`; respon `{"translatedText": [...]}` en el mateix ordre. Client: `LibreTranslateClient`.

## Configuració

| Variable | Per defecte | Ús |
|---|---|---|
| `LIBRETRANSLATE_URL` | (cap) | Sense, no hi ha traductor |
| `LIBRETRANSLATE_TIMEOUT_SECONDS` | 4 | Molt per sota dels 10 s que espera l'app: si va lent, l'app rep l'anglès a temps |
| `LIBRETRANSLATE_API_KEY` | (cap) | Només per a una instància que la demani |
| `COMPOSE_PROFILES` | (cap) | `translation` arrenca el contenidor |

A producció s'activa amb les variables de GitHub `COMPOSE_PROFILES=translation` i `LIBRETRANSLATE_URL=http://libretranslate:5000`, opcionals al CD (`ENV_OPTIONAL` de `cd.yml`).

## Fallades

Si no respon a temps, no s'hi pot connectar o respon una cosa inservible, el client llança `APOD_TRANSLATION_UNAVAILABLE`; `ApodService` la captura, serveix l'APOD en anglès i no desa res. Mai és un error per a l'usuari.
