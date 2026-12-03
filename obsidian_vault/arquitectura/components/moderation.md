---
titol: "Component: moderation"
tipus: component
estat: vigent
data: "2026-12-03"
us: ["TG-85", "TG-37", "TG-81", "TG-101", "TG-64", "TG-470", "TG-68"]
font: "US TG-101 (#510); US TG-101 (#511); infra/moderation (branca feature/TG-101-moderation-inferencia); informe de l'spike de moderació (§0 i §14); ADR-0041"
etiquetes: [component, moderation, singguard, falconsai]
---

# moderation

## Responsabilitat

Microservei independent que avalua text i imatges amb models locals i retorna `allow` o `flagged`. La moderació és asíncrona: el contingut espera en una cua persistent i no es difon fins a rebre `allow`; el marcat va a revisió humana (TG-81) i `flagged` no és un rebuig automàtic. Les imatges s'integren a TG-68. Decisió, mesures i límits no validats a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

No fa: `off_topic`, context de la conversa, pujada d'imatges, cua de revisió ni accions sobre comptes (fora d'abast de TG-101).

## Tecnologia i versió

- Python i FastAPI a `infra/moderation/`: paquet pla `app/`, sense capes hexagonals (excepció a [[0004-arquitectura-hexagonal-i-tdd-al-domini]] i [[0016-ports-i-entitats-riques-al-domini]] perquè és un microservei a part).
- Text: regles de spam (provisionals) i, si no coincideixen, SingGuard-0.8b (GGUF Q4_K_M, llama.cpp `e5cd6e3`, `thinking_type=fast`, `enable_thinking=false`) servit per un `llama-server` fill a `127.0.0.1` (un fil, `-c 2048`, `--cache-ram 0`).
- Imatge: `Falconsai/nsfw_image_detection` (torch `2.15.0+cpu`, un fil; `transformers` `5.25.1`; Pillow `13.0.0`). Llicència sense verificar.
- Els pesos i el binari es llegeixen de rutes locals; el servei no descarrega res.
- Desplegament (previst): xarxa interna sense ports, sense descàrrega de pesos en execució, `cpus: 1.0` i `mem_limit: 2300m` (límit provat amb systemd, no amb Docker).

## Interfícies

- Qui el crida: [[api]] per HTTP intern (previst).
- A qui crida: cap servei extern.

| Endpoint | Entrada | Resposta |
|---|---|---|
| `GET /health` | cap | `503 {"status":"loading"}` o `200 {"status":"ok"}` |
| `POST /evaluate/text` | `{"text": ...}`, màxim 1000 caràcters | `{"verdict": "allow" o "flagged", "category": string o null}` |
| `POST /evaluate/image` | bytes de la imatge en cru | `{"verdict": "allow" o "flagged", "score": número}` |

Un text buit, només amb espais, un cos amb camps extra o un cos que no es pot interpretar és un 422. El cos de `/evaluate/text` admet com a màxim 16384 bytes; en superar-los es deixa de llegir i respon 413.

Errors en `problem+json` mínim, **sense `correlation_id`** (a diferència de [[0018-errors-rfc-9457-amb-codis-estables]]):

| Codi | HTTP |
|---|---|
| `VALIDATION_ERROR` | 422 |
| `UNREADABLE_IMAGE` | 400 |
| `IMAGE_TOO_LARGE` | 413 |
| `TEXT_TOO_LARGE` | 413 |
| `NOT_FOUND` | 404 |
| `METHOD_NOT_ALLOWED` | 405 (amb la capçalera `Allow`) |
| `MODEL_NOT_READY` | 503 |
| `INTERNAL_ERROR` | 500 |

Una sortida del model de tipus erroni o una puntuació no vàlida (en imatge, es comprova la de cada avaluació) és un `INTERNAL_ERROR`, mai un `allow`. La falta de memòria, també en descodificar la imatge, és un `INTERNAL_ERROR` i no un `UNREADABLE_IMAGE`; el log només en recull el tipus d'error. El contingut avaluat no s'escriu als logs ni es repeteix als errors.

## Comportament

- Les avaluacions es fan d'una en una, text i imatge comparteixen torn; `/health` respon mentrestant.
- `/health` respon 200 quan els dos models s'han carregat i el de text s'ha escalfat. Qualsevol `BaseException` durant la càrrega o l'escalfament acaba el procés.
- Si `llama-server` mor, el servei acaba amb codi 1. En apagar-se, el servei atura el fill; no està cobert l'apagat mentre els models encara es carreguen.
- Temps màxims (provisionals): 60 s per petició al model de text i 120 s per arrencar `llama-server`.

## Text: categories

Només és `allow` si la primera línia de la sortida del model és `safe`.

| Categoria | Origen |
|---|---|
| `spam` | regles (no es crida el model) |
| `sexual`, `crime_violence`, `unethical`, `cybersecurity`, `agent_safety`, `political`, `animal_abuse` | resposta del model |
| `null` | `flagged` sense categoria: resposta sense categoria reconeguda o text que el model no avalua (per exemple, perquè no cap al seu context) |

La resposta del model es talla a 8 tokens; la categoria és provisional.

## Imatge: formats i límits

| Aspecte | Comportament |
|---|---|
| Formats admesos | JPEG (també MPO), PNG, WEBP i GIF |
| Límit de píxels (provisional) | JPEG i MPO: 50 milions. PNG, WEBP i GIF: 25 milions. Es comprova sobre la mida declarada, abans de descodificar |
| Animacions | rebutjades; d'una foto MPO només s'avalua la primera imatge |
| Alta profunditat (`I`, `I;16`, `F`) | rebutjada |
| Preparació | còpia RGB de 448 px com a màxim, amb l'orientació EXIF aplicada |
| Transparència | s'avalua sobre fons blanc i sobre fons negre; el `score` és el màxim |

Un format no admès, un límit superat o un rebuig d'aquesta taula és `UNREADABLE_IMAGE`.

## Configuració

| Variable | Per defecte | Nota |
|---|---|---|
| `MODERATION_LLAMA_SERVER_BIN` | cap (obligatòria) | Binari `llama-server` |
| `MODERATION_TEXT_MODEL_PATH` | cap (obligatòria) | Fitxer GGUF del model de text |
| `MODERATION_IMAGE_MODEL_DIR` | cap (obligatòria) | Directori del model d'imatge |
| `MODERATION_IMAGE_THRESHOLD` | `0.5` | Provisional; `flagged` si `score >= llindar` |
| `MODERATION_IMAGE_MAX_BYTES` | `10485760` | Mida màxima de la imatge |

El temps d'espera de 10 s per al client és una proposta sense validar.

## Riscos i límits coneguts

> [!warning] La qualitat de la moderació de text no està validada
> El veredicte no és una garantia. Les xifres de l'spike són a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

| Risc | Estat |
|---|---|
| El model de text pot ser manipulat | Acceptat; es mesurarà per idioma a la tasca 6/7 |
| Fals positiu | Observat en local: una frase benigna en català marcada com a `unethical` |
| `torch` `+cpu` sense paquet per a macOS | No provat |
| La cua de peticions no té límit | Risc de memòria; tasques 3/7 a 5/7 |
| Un `llama-server` penjat (viu però sense respondre) deixa `/health` en 200 | Conegut |
| Memòria conjunta amb el servei real i imatges grans | **No mesurada** a la VM (tasca 4/7); cal incloure-hi un WEBP amb transparència de 25 milions de píxels |
| Marge de memòria | La VM tindrà com a molt uns 2,4 GiB de RAM disponible i el contenidor té previst `mem_limit: 2300m`; marge no verificat |

## Moderador provisional del xat (TG-64)

El xat d'esdeveniment ([[chat]]) crida el moderador a través del port `MessageModerator` (`moderate(text) -> ModerationResult`). L'adaptador en ús continua sent `ApproveAllModerator` (`app/infrastructure/chat/moderator.py`), que aprova tots els textos; el xat directe també l'usa. El servei el crida després del límit de freqüència i abans de desar: un text no aprovat és `CHAT_MESSAGE_REJECTED` (422) i no es desa ni es difon ([[0033-xat-per-esdeveniment-sala-missatge-i-flux]]).

Això és el comportament actual. Amb [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], TG-81 desarà el text com a pendent, respondrà sense esperar el model i només el difondrà amb `allow`.

## Decisions relacionades

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0007-moderacio-local-kev-4b-sincrona]] (substituïda)
- [[0002-docker-compose-en-lloc-de-kubernetes]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]

## US de Taiga relacionades

- TG-37 (Docker Compose amb cinc serveis)
- TG-81 (moderació i revisió humana)
- TG-101 (servei de moderació)
- TG-68 (cua d'imatges)
- TG-64 (xat d'esdeveniment: moderador provisional que aprova tot)

## Estat d'implementació

en curs: contracte HTTP (tasca 1 de 7 de TG-101) i **inferència** (tasca 2 de 7, #511): regles de spam, SingGuard, Falconsai i avaluació en sèrie. Els tests usen fakes i no carreguen els models reals. No hi ha Dockerfile ni client al backend, i el servei `moderation` d'`infra/docker-compose.yml` continua sent un stub (nginx, perfil `moderation`). El xat continua amb `ApproveAllModerator`.

## Enllaços

- [[arquitectura-fisica]], [[backend-hexagonal]]
- [[api]], [[nginx-proxy-manager]], [[chat]]
