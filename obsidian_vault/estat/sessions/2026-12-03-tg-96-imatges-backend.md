---
titol: "Sessió 2026-12-03: imatges de les publicacions, backend i infra (TG-96, PR 1 de 2)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-96"]
font: "Taiga: US TG-96 i tasques #827-#831; decisions de Manel (03/12/2026); backend/app/{domain,application,infrastructure}/posts, backend/app/infrastructure/images, infra/nginx-proxy-manager/security-headers.conf, backend/Dockerfile"
etiquetes: [sessio, sprint-3, publicacions, imatges, media, backend, infra]
---

# Sessió 2026-12-03 · Imatges de les publicacions, backend i infra (TG-96)

## Objectiu

Primera PR de TG-96: el backend accepta una imatge opcional en crear una publicació, la desa recodificada al volum de media i la retorna com a `image_url`; el proxy limita les pujades. La segona PR (apilada) hi posarà el selector de fotos i la imatge a l'app.

## Què s'ha fet

- Dependències `pillow==13.0.0` i `python-multipart==0.0.34` (`uv`).
- `LocalImageStore` (`app/infrastructure/images/`), adaptador del port nou `PostImageStore`:
  - només JPEG, PNG o WebP sencers, i una imatge de més de 60 MP es rebutja;
  - gira la imatge segons l'EXIF, la redueix a 2.048 px i la desa en JPEG (PNG si té transparència), sense metadades;
  - escriu a `posts/<uuid>.<ext>` amb un `.part` i un renom.
- `Post.image_path`, migració `f1a96c3d2b40` i `PostService`:
  - la imatge es desa després de validar l'esdeveniment i el text, i s'esborra si la publicació no es pot desar o quan s'esborra la publicació;
  - editar no la toca;
  - errors: 413 `IMAGE_TOO_LARGE` (classe nova `PayloadTooLargeError`), 422 `INVALID_IMAGE` i 503 `MEDIA_UNAVAILABLE`.
- Router: `POST /api/events/{id}/posts` accepta *multipart* (`text`, `image`) i continua acceptant JSON; `image_url` a totes les respostes; OpenAPI amb els dos cossos (`openapi_extra`) i `schema.d.ts` regenerats.
- Infra:
  - `client_max_body_size 6m` a `security-headers.conf`;
  - `mkdir -p /app/media` al `Dockerfile`;
  - test `infra/scripts/test-upload-size.sh` al job `proxy`;
  - secció «Imatges de les publicacions» als tres README d'`infra` (tornar a enganxar `security-headers.conf` i un `chown` del volum de producció).
- Catàleg d'errors (`gestio-errors`) amb els tres codis nous; textos pendents d'aprovació.
- Verificació en local:
  - backend: 4.091 tests, contracte schemathesis inclòs; diff-cover 100 %; ruff, mypy i lint-imports;
  - frontend: 3.483 tests i typecheck;
  - proxy: `test-upload-size.sh`, `test-public-pages.sh`, `test-rate-limit.sh` i `test-npm-startup.sh`;
  - la imatge Docker construïda, amb `/app/media` de l'`appuser`, i un volum nou on l'API pot escriure.
  - mutation testing del domini canviat (mutmut, `posts`): 92,27 % (187 morts, 18 supervivents, 28 timeouts).

## Errors trobats

- [[2026-12-03-tg-96-formulari-multipart-amb-camps-de-mes]]
- [[2026-12-03-tg-96-bd-dels-workers-amb-la-migracio-d-una-altra-branca]]
- [[2026-12-03-tg-96-curl-de-windows-al-test-del-proxy]]
- El `.gitignore` arrel ignora qualsevol carpeta `media/` (els fitxers pujats): el mòdul es diu `images` i no `media` perquè no quedi fora del repositori.

## Decisions preses

- [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]] (decisions de Manel, 03/12/2026): imatge al mateix POST, 5 MB, 2.048 px, JPEG/PNG/WebP, recodificar sempre i esborrar el fitxer amb la publicació.
- JSON continua acceptat al POST perquè les versions de l'app ja instal·lades no es trenquin.
- `client_max_body_size` de 6 MB per a tot el host: cap altre endpoint necessita cossos més grans.

## Canvis al vault

- [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]] nova, a l'índex i enllaçada des de l'ADR-0009.
- [[api]], [[model-de-domini]] i [[nginx-proxy-manager]].

## Pendent / següents passos

- [ ] PR 2 (apilada): adjuntar una foto al formulari (`expo-image-picker`), mostrar-la a la publicació amb text alternatiu, textos dels errors en ca/es/en (tasca #830).
- [ ] Després del desplegament: tornar a enganxar `security-headers.conf` a NPM i fer el `chown` del volum (README d'`infra`).
- [x] La migració `f1a96c3d2b40` penja de `e5a2c8f1b7d3`, com la de TG-740 (`c4d7e2a9f740`): la PR que es fusioni segona haurà de fer penjar la seva migració de l'altra. Fet el 05/12/2026: TG-740 ja era a `develop`; merge de `develop` i `f1a96c3d2b40` penja ara de `c4d7e2a9f740`, amb `test_tg96_image_migration_follows_hidden_content` en vermell abans del canvi. Després TG-55 (#223) va entrar a `develop` amb la migració `73b992c432d4`, també sobre `c4d7e2a9f740`, i l'ADR-0043: `f1a96c3d2b40` penja ara de `73b992c432d4` i l'ADR de les imatges passa a ser l'[[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]] (05/12/2026).

## US de Taiga

- TG-96
