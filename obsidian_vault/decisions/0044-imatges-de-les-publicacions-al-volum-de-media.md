---
titol: "Imatges de les publicacions: recodificades al volum de media i servides per nginx-proxy-manager"
tipus: adr
estat: proposada
data: "2026-12-03"
us: ["TG-96"]
font: "TG-96 (tasques #827 a #831) i decisions de Manel (03/12/2026); backend/app/infrastructure/images/image_store.py, backend/app/application/posts/post_service.py, backend/app/infrastructure/posts/router.py, infra/nginx-proxy-manager/security-headers.conf, backend/Dockerfile"
etiquetes: [adr, media, imatges, publicacions, privacitat, nginx-proxy-manager, backend]
---

# ADR-0044 · Imatges de les publicacions: recodificades al volum de media i servides per nginx-proxy-manager

## Context

[[0009-nginx-proxy-manager-serveix-media-i-spa-admin|ADR-0009]] ja decidia que els fitxers de les usuàries són en un volum local i que nginx-proxy-manager els serveix (`/media/`, configurat a TG-89), però no com arriben al volum. TG-96 hi afegeix la primera pujada: una imatge opcional a les publicacions dels esdeveniments.

Una foto de mòbil porta metadades (EXIF, sovint la ubicació GPS), pot fer desenes de MB i és contingut que no és de confiança: el servidor no pot desar-la tal com arriba ni deixar que una pujada n'ompli el disc.

## Decisió

- **Contracte:** el mateix `POST /api/events/{id}/posts` accepta `multipart/form-data` (`text` i `image` opcional). Continua acceptant JSON, perquè les versions de l'app ja instal·lades l'envien. La resposta de les publicacions porta `image_url` (`/media/posts/<uuid>.jpg` o `.png`, o `null`). Editar una publicació només en canvia el text.
- **Validació i privacitat:** només JPEG, PNG o WebP sencers de fins a 5 MB (`INVALID_IMAGE` 422, `IMAGE_TOO_LARGE` 413). El servidor sempre descodifica la imatge i la torna a codificar amb Pillow:
  - la gira segons l'EXIF i la redueix a un costat màxim de 2.048 px;
  - la desa en JPEG, o en PNG si té transparència.

  Del fitxer original no se'n guarda cap byte, i amb ell desapareixen les metadades (GPS inclòs). Una imatge de més de 60 MP es rebutja abans de descodificar-la (bomba de descompressió).
- **Emmagatzematge:** port `PostImageStore` (domini) i adaptador `LocalImageStore`, que escriu a `MEDIA_ROOT/posts/` (`/app/media`, el volum `media_data`). Escriu primer a un fitxer `.part` i el renomena, perquè nginx no serveixi mai un fitxer a mig escriure. La taula `posts` només guarda la ruta relativa (`image_path`).
- **Cicle de vida:** la imatge es desa després de validar l'esdeveniment i el text, i s'esborra si la publicació no es pot desar. En esborrar la publicació s'esborra primer el fitxer i després la fila: si el fitxer no es pot esborrar, la publicació es manté i la petició falla amb 503 `MEDIA_UNAVAILABLE`, de manera que tornar-ho a provar ho esborra tot (review de la PR #252). Al revés, la imatge quedaria pública sense cap fila per trobar-la.
- **Proxy:** `client_max_body_size 6m` al proxy host (NPM deixa passar fins a 2.000 MB), perquè l'API no hagi d'escriure al disc una pujada enorme abans de rebutjar-la. El 413 del proxy porta el mateix problem+json que el de l'API (`IMAGE_TOO_LARGE`; review de la PR #252). Les capçaleres de `/media/` (`sandbox`, `nosniff`, de TG-89) no canvien.
- **Permisos:** la imatge de l'API crea `/app/media` de l'`appuser`, i un volum nou n'hereta el propietari. El volum de producció, que ja existia, se li dona una sola vegada amb `chown` (README d'`infra`).

## Conseqüències

### Positives

- Cap metadada personal de les fotos surt del servidor, encara que l'app no les tregui.
- Mida i format previsibles a l'app (2.048 px com a màxim) i al disc.
- Les versions antigues de l'app continuen publicant text sense canvis.
- No cal cap servei extern ni cap contenidor nou.

### Negatives (assumides)

- Recodificar consumeix CPU de l'API (en un fil a part, `asyncio.to_thread`); amb 5 MB i 2.048 px és acceptable per al volum d'un projecte acadèmic.
- Un JPEG es torna a comprimir (qualitat 85): es perd una mica de qualitat respecte de l'original.
- Si no es pot desar una publicació, la seva imatge s'esborra; si tampoc es pot, es queda al volum (es veu al log), però cap fila no hi apunta. Les imatges de les publicacions ocultades per moderació (TG-740) també s'hi queden: netejar-les és fora d'abast. En esborrar un compte a petició, el procediment de `infra/README.md` esborra les imatges de les seves publicacions (review de la PR #252).
- El cos *multipart* es llegeix a mà al router (FastAPI no admet dos tipus de cos en una ruta), i l'OpenAPI el descriu amb `openapi_extra`.

## Alternatives descartades

- **Desar el fitxer tal com arriba i treure només l'EXIF:** un fitxer manipulat podria portar altres dades o no ser la imatge que diu ser; recodificar-lo ho descarta tot.
- **Un endpoint de pujada a part (`POST /api/media`) i després la publicació amb l'id:** dues peticions i fitxers orfes si la segona falla; decisió de Manel (03/12/2026): al mateix POST.
- **Servei extern d'emmagatzematge d'objectes:** ja descartat a [[0009-nginx-proxy-manager-serveix-media-i-spa-admin|ADR-0009]].
- **Només multipart:** trencaria les versions de l'app instal·lades, que envien JSON.

## US de Taiga relacionades

- TG-96 (pujada d'imatges a les publicacions)
- TG-89 (nginx-proxy-manager i `/media/`)
- TG-628 (publicacions dels esdeveniments)

## Enllaços

- [[0009-nginx-proxy-manager-serveix-media-i-spa-admin]]
- [[nginx-proxy-manager]]
- [[api]]
- [[model-de-domini]]
- [[seguretat]]
