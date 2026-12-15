---
titol: "Sessió TG-949: fotos als xats"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-949"]
font: "Implementació de TG-949 a la branca feature/TG-949-fotos-als-xats"
etiquetes: [sessio, xat, imatges]
---

# Sessió TG-949: fotos als xats

## Què s'ha fet

- Backend: `POST /api/chat/images`, `image_path` als missatges de sala i directes (migració `a949c3d5e7f1`), `image_url` a les respostes i als frames, validació de la referència, text opcional si hi ha foto.
- Frontend: selector de galeria al compositor amb vista prèvia, pujada a l'executor de la cua, foto a la bombolla, vista prèvia «Foto» a les llistes, textos ca/es/en.
- OpenAPI i tipus regenerats.

## Decisions

- [[0053-fotos-als-xats]]: pujada prèvia per REST i referència al frame; 5 MB i JPEG/PNG/WebP; carpeta `chat`.
- Sense moderació d'imatge als xats (decisió de la persona): US de seguiment.

## Pendents

- US de seguiment: moderar les fotos dels xats i mostrar-les a la cua humana (ADR-0041/0048/0049).
- Neteja de fotos orfes i de missatges ocults (com ADR-0044).
- Documentar `client_max_body_size` si el proxy no cobreix `/api/chat/images` (ja és 6 MB per al proxy host).

## Notes creades o canviades

- [[0053-fotos-als-xats]], [[chat]], [[api]], [[00-index]]
