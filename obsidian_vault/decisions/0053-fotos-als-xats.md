---
titol: "Fotos als xats: pujada prèvia per REST i referència al frame"
tipus: adr
estat: proposada
data: "2026-12-15"
us: ["TG-949"]
font: "TG-949 i decisions de la persona responsable de la US (15/12/2026); backend/app/application/chat/chat_image_service.py, backend/app/infrastructure/chat/router.py, frontend/src/features/chat/photoUpload.ts"
etiquetes: [adr, xat, media, imatges, backend, frontend]
---

# ADR-0053 · Fotos als xats

## Context

Els xats (sala d'esdeveniment, sala de sortida i xat directe) només enviaven text, pel WebSocket i per la cua persistent del client ([[0046-xat-a-la-cua-persistent-del-client|ADR-0046]]). TG-949 hi afegeix l'enviament d'una foto de la galeria. Les imatges de les publicacions ja es recodifiquen i es desen al volum de media ([[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]).

## Decisió

- **Un sol mecanisme per als tres xats.** `POST /api/chat/images` (`multipart/form-data`, camp `image`) desa la foto i retorna `{image, image_url}`. Després, el frame `message` (sales) o `dm.send` (directe) porta `image` amb la referència i el `client_message_id` de sempre.
- **Per què no al mateix frame o POST:** el WebSocket no porta binaris grans i la cua d'ADR-0046 ja és idempotent pel `client_message_id`. ADR-0044 descartava la pujada a part pels fitxers orfes; aquí s'accepta (vegeu Conseqüències) perquè el transport del missatge no és HTTP.
- **Validació i privacitat:** les de l'ADR-0044: només JPEG, PNG o WebP de fins a 5 MB (`INVALID_IMAGE` 422, `IMAGE_TOO_LARGE` 413), recodificada amb Pillow sense metadades, costat màxim 2.048 px. `LocalImageStore` amb la carpeta pròpia `chat` (`/media/chat/<uuid>.jpg|png`). Límit de pujades per usuària: 10 cada 60 s (`CHAT_IMAGE_RATE_LIMIT`, `CHAT_IMAGE_RATE_LIMIT_WINDOW_SECONDS`), amb el comptador de Redis obert si cau (ADR-0005).
- **Referència:** el missatge només accepta una ruta `chat/<uuid>.jpg|png` (`INVALID_IMAGE` si no). No es comprova que la foto sigui de qui l'envia: l'identificador és un UUIDv7 no endevinable.
- **Missatge:** un missatge té text, foto o tots dos (`image_path`, nul·lable; el `CHECK` és `length(text) >= 1 OR image_path IS NOT NULL`). Una foto sense text té `text: ""`. Un reintent amb el mateix `client_message_id` i una altra foto és `CHAT_IDEMPOTENCY_CONFLICT` / `DIRECT_IDEMPOTENCY_CONFLICT`. Un missatge ocultat per moderació (TG-740) tampoc no mostra la foto.
- **Client:** la foto triada (`expo-image-picker`, només galeria) es valida (format i 5 MB) abans d'encuar-la. L'entrada de la cua guarda `image: {uri, name, type}`; l'executor puja la foto quan li toca i en guarda la referència mentre l'app viu, de manera que un frame que falla i es reintenta no la torna a pujar. Un error de pujada surt amb el seu codi i el reintent és el de la cua (`IMAGE_TOO_LARGE` i `INVALID_IMAGE` no es poden reintentar).
- **Moderació:** **les fotos dels xats no passen per moderació d'imatge** en aquesta US (decisió de la persona). El worker no avalua un missatge sense text i l'aprova (només hi ha res a avaluar si hi ha text). No es toquen [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai|ADR-0041]], [[0048-cua-persistent-de-moderacio-amb-un-sol-worker|ADR-0048]] ni [[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049]]. **US de seguiment pendent:** moderar la imatge dels xats i mostrar-la a la cua humana.
- **Retenció:** com a ADR-0044, les fotos orfes (pujades que no arriben a cap missatge) i les dels missatges ocultats no es netegen en aquesta US.
- **Push del xat directe:** un missatge amb foto i sense text s'anuncia amb la icona de càmera, perquè el servidor no escriu en cap idioma.

## Conseqüències

- Una foto es pot pujar i el missatge no arribar mai a enviar-se (error, app tancada): queda un fitxer sense fila. Acotat pel límit de pujades i pel límit de 5 MB; la neteja és una US de seguiment.
- L'ack del frame no porta l'adreça: l'executor del client la coneix per la pujada.

## Alternatives descartades

- **Base64 dins del frame:** 5 MB x 1,33 pel WebSocket, fora del límit del proxy.
- **Un `POST` REST de tot el missatge (com els posts):** trencaria el model d'enviament pel socket i la cua d'ADR-0046.

## US de Taiga relacionades

- TG-949 (fotos als xats)
- TG-96 (imatges de les publicacions)
- TG-66 (cua persistent del xat)

## Enllaços

- [[0044-imatges-de-les-publicacions-al-volum-de-media]]
- [[0046-xat-a-la-cua-persistent-del-client]]
- [[chat]]
- [[api]]
- [[moderation]]
