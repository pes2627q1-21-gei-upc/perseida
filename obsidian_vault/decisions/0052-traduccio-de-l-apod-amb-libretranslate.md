---
titol: "Traducció de l'APOD amb LibreTranslate propi i cache de 30 dies"
tipus: adr
estat: acceptada
data: "2026-12-14"
us: ["TG-869"]
font: "TG-869 i decisió de la persona responsable de la US (14/12/2026); backend/app/application/apod/apod_service.py, backend/app/infrastructure/apod/libretranslate_client.py i infra/docker-compose.yml"
etiquetes: [adr, apod, i18n, backend, infraestructura]
---

# ADR-0052 · Traducció de l'APOD amb LibreTranslate

## Context

La NASA escriu el títol i l'explicació de l'APOD en anglès. TG-869 demana mostrar-los en l'idioma de l'app (català, castellà o anglès) i desar la traducció a la cache perquè no es tradueixi a cada petició. El backend no tenia cap traductor.

Opcions valorades: Azure Translator, Google Cloud Translation, MyMemory i LibreTranslate. Les dues primeres demanen un compte i una clau (Google, també facturació); MyMemory té un límit diari baix.

## Decisió

- **LibreTranslate en un contenidor propi** (`libretranslate`, imatge `libretranslate/libretranslate`), només amb `en`, `ca` i `es`. Sense clau ni cost; el text de l'APOD no surt del servidor.
- És **opcional**, com `moderation`: perfil `translation` de Compose i `LIBRETRANSLATE_URL` a l'API. Sense URL no hi ha traductor.
- `GET /api/apod?lang=ca|es|en`. Sense `lang` o amb `en`, el text original de la NASA. L'app hi envia el seu idioma.
- `ApodService` tradueix el títol i l'explicació en una sola crida (port `ApodTranslator`) i desa l'APOD traduït a Redis amb la clau `apod:<data>:<idioma>` durant **30 dies**: un APOD publicat no canvia.
- **Best effort:** si el traductor falla o respon una cosa inservible, l'APOD arriba en anglès i no es desa res, així que la petició següent ho torna a provar. Mai és un error per a l'usuari.

## Conseqüències

- Cal activar el perfil `translation` i posar `LIBRETRANSLATE_URL=http://libretranslate:5000` al servidor; fins llavors l'APOD continua en anglès.
- El contenidor necessita memòria (límit de 1,5 GB) i baixa els models la primera vegada: per això també és a la xarxa `gateway`.
- La qualitat de la traducció és la d'un model obert, inferior a la dels serveis comercials.
