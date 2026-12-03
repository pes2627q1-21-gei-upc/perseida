---
titol: "Component: moderation"
tipus: component
estat: vigent
data: "2026-12-02"
us: ["TG-85", "TG-37", "TG-81", "TG-101", "TG-64", "TG-470", "TG-68"]
font: "US TG-101 (#510); infra/moderation (branca feature/TG-101-moderation-contracte); informe de l'spike de moderació (§0 i §14); ADR-0041"
etiquetes: [component, moderation, singguard, falconsai]
---

# moderation

## Responsabilitat

Microservei independent que avalua text i imatges amb models locals i retorna `allow` o `flagged`. El text s'avalua abans de publicar-se i les imatges esperen en una cua persistent (s'integra a TG-68). La revisió és asíncrona: el text marcat es publica i va a revisió humana (TG-81), la imatge marcada espera la revisió, i `flagged` no és un rebuig. Decisió, mesures i límits no validats a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

No fa: `off_topic`, context de la conversa, pujada d'imatges, cua de revisió ni accions sobre comptes (fora d'abast de TG-101).

## Tecnologia i versió

- Python i FastAPI a `infra/moderation/`: paquet pla `app/`, sense capes hexagonals (excepció a [[0004-arquitectura-hexagonal-i-tdd-al-domini]] i [[0016-ports-i-entitats-riques-al-domini]] perquè és un microservei a part).
- Text (previst): regles de spam i SingGuard-0.8b (GGUF Q4_K_M, llama.cpp `e5cd6e3`, `thinking_type=fast`, `enable_thinking=false`).
- Imatge (previst): `Falconsai/nsfw_image_detection` (torch `2.15.0+cpu`). Llicència sense verificar.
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

Una sortida del model de tipus erroni o una puntuació fora de rang és un `INTERNAL_ERROR`, mai un `allow`. Qualsevol `BaseException` durant la càrrega o l'escalfament acaba el procés.

## Configuració

| Variable | Per defecte | Nota |
|---|---|---|
| `MODERATION_IMAGE_THRESHOLD` | `0.5` | Provisional; `flagged` si `score >= llindar` |
| `MODERATION_IMAGE_MAX_BYTES` | `10485760` | Mida màxima de la imatge |

El temps d'espera de 10 s per al client és una proposta sense validar.

## Moderador provisional del xat (TG-64)

El xat d'esdeveniment ([[chat]]) crida el moderador a través del port `MessageModerator` (`moderate(text) -> ModerationResult`). L'adaptador en ús continua sent `ApproveAllModerator` (`app/infrastructure/chat/moderator.py`), que aprova tots els textos; el xat directe també l'usa. El servei el crida després del límit de freqüència i abans de desar: un text no aprovat és `CHAT_MESSAGE_REJECTED` (422) i no es desa ni es difon ([[0033-xat-per-esdeveniment-sala-missatge-i-flux]]).

Això és el comportament actual. Amb [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], TG-81 mantindrà la crida síncrona, però un text marcat (o sense resposta de `moderation`) es desarà i difondrà amb marca per a revisió.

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

en curs: **només el contracte HTTP** (primera de 7 tasques de TG-101), amb classificadors simulats als tests. No hi ha models, Dockerfile ni client al backend, i el servei `moderation` d'`infra/docker-compose.yml` continua sent un stub (nginx, perfil `moderation`). El xat continua amb `ApproveAllModerator`.

## Enllaços

- [[arquitectura-fisica]], [[backend-hexagonal]]
- [[api]], [[nginx-proxy-manager]], [[chat]]
