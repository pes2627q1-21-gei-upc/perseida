---
titol: "Component: chat"
tipus: component
estat: vigent
data: "2026-12-15"
us: ["TG-64", "TG-654", "TG-469", "TG-470", "TG-65", "TG-73", "TG-668", "TG-101", "TG-81", "TG-865", "TG-949"]
font: "backend/app/{domain,application,infrastructure}/chat; ADR-0030 i ADR-0033; Taiga: US TG-64 i tasca TG-470; TG-65 i backend/app/infrastructure/direct_chat (23/11/2026); TG-668 i ADR-0038 (01/12/2026); TG-81 (#712): canal direct-user i trama moderation.status (08/12/2026); TG-865 (#893): trama chat.activity (14/12/2026)"
etiquetes: [component, chat, websocket, backend, redis, postgres]
---

# chat

## Responsabilitat

Xat d'esdeveniment i de sortida: una sala per esdeveniment astronòmic (0..1), només per a qui hi està subscrit, i una per sortida d'observació (0..1), només per als seus participants (TG-668, [[0038-xat-per-sortida-sala-generalitzada-i-participants]]), amb historial a [[postgres]] i difusió en temps real per WebSocket sobre el pub/sub de [[redis]]. Desa cada missatge de manera idempotent, `pending` i encuat per moderar en la mateixa transacció (TG-81, [[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]). No es difon en enviar-lo: el difon el worker de moderació quan l'aprova (des de la 5/8, [[moderation]]). Els altres només veuen a l'historial i a la llista de sales els missatges aprovats; l'autora hi veu també els seus pendents i en revisió. Decisions i regles a [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]; protocol de frames a [[0030-protocol-websocket-i-revocacio-per-pub-sub]].

## Tecnologia i versió

Mòdul hexagonal ([[0004-arquitectura-hexagonal-i-tdd-al-domini]]) dins l'únic procés FastAPI ([[0003-un-sol-proces-fastapi]]):

| Capa | Ruta | Contingut |
|---|---|---|
| Domini | `app/domain/chat/` | `RoomTarget`, `ChatRoom`, `ChatMessage`, `ChatAuthor`, cursor i pàgines (`models.py`); ports `ChatRepository`, `SendRateLimiter`, `RepublishGuard`, `EventSubscriptions`, `OutingParticipation` (`ports.py`); codis (`errors.py`) |
| Aplicació | `app/application/chat/` | `ChatService` (`chat_service.py`) |
| Infraestructura | `app/infrastructure/chat/` | `router.py` (REST), `ws_handler.py` (`ChatWsHandler`, sales `chat:event:<id>` i `chat:outing:<id>`), `repository.py` i `tables.py` (PostgreSQL), `rate_limiter.py` i `republish_guard.py` (Redis), `config.py` i `dependencies.py` |

## Interfícies

- Qui el crida: l'app, per REST (llistat, sala i historial) i pel WebSocket `/api/ws` (subscriure's i enviar). Tots els endpoints demanen sessió.
- A qui crida: [[postgres]] (sales i missatges), [[redis]] (límit de freqüència, guarda de republicació i pub/sub). El repositori encua els missatges nous a `moderation_queue` (TG-81).

### Endpoints REST

| Endpoint | Què fa |
|---|---|
| `GET /api/chat/rooms` | Sales dels esdeveniments subscrits i de les sortides on es participa (camp `kind`: `event` o `outing`; `event_id` o `outing_id`, l'altre `null`), amb el darrer missatge (o `null`), del més recent al més antic |
| `PUT /api/events/{event_id}/chat/room` | Obre la sala (la crea si cal); idempotent, sempre 200. 403 `FORBIDDEN` si no hi ha subscripció; 404 `EVENT_NOT_FOUND` |
| `GET /api/events/{event_id}/chat/messages?limit=&before=` | Pàgina d'historial, del més nou al més antic; `limit` 1 a 50 (50 per defecte), `before` és el `next_cursor` opac anterior. 422 `CHAT_INVALID_LIMIT` o `CHAT_INVALID_CURSOR` |

| `PUT /api/outings/{outing_id}/chat/room` | Com el d'esdeveniment, per a una sortida (TG-668). 403 `FORBIDDEN` si no s'hi participa (l'autora sempre hi participa); 404 `OUTING_NOT_FOUND` |
| `GET /api/outings/{outing_id}/chat/messages?limit=&before=` | Historial d'una sortida, igual que el d'esdeveniment; cal participar-hi |

Enviar no és REST: va pel WebSocket. Els errors són `application/problem+json` amb `code` estable ([[0018-errors-rfc-9457-amb-codis-estables]]). Cada missatge porta `id`, `room_id`, `author {id, name}`, `text`, `sent_at` i `moderation_status` (TG-81); `name` és el del perfil (pot ser `null`) i mai el correu.

### Frames WebSocket

La sala és `chat:event:<event_id>` o, per a una sortida, `chat:outing:<outing_id>` (UUID en forma canònica). Cada prefix té el seu `ChatWsHandler` (paràmetre `kind`); els frames i els errors són els mateixos, i a la sala de sortida el permís és la participació, no la subscripció.

| Frame del client | Resposta |
|---|---|
| `subscribe` | Eco amb `payload: {}`; `FORBIDDEN` si no hi ha subscripció |
| `message` amb `payload {text, client_message_id}` | Ack `{id, sent_at, moderation_status}` del missatge desat (`pending` si és nou, l'estat real en un reintent; TG-81). Un missatge nou no es difon en enviar-lo: quan el worker l'aprova, el difon amb `from: null` a tots els subscriptors de la sala, també a l'autora, i el client el deduplica per `id` (TG-81, 5/8). Un reintent que torna a difondre un missatge aprovat no en fa eco a la sessió emissora. Errors: `VALIDATION_ERROR` (falta text o `client_message_id` canònic), `NOT_SUBSCRIBED`, `FORBIDDEN`, `RATE_LIMITED`, `CHAT_MESSAGE_EMPTY`, `CHAT_MESSAGE_TOO_LONG`, `CHAT_IDEMPOTENCY_CONFLICT`, `PUBSUB_UNAVAILABLE` |
| `unsubscribe` | Eco |

Un `unsubscribe` enviat pel servidor (sense petició) vol dir que s'ha perdut la sala (baixa de l'esdeveniment o, a una sortida, haver-la deixat: `OutingService.leave` ho anuncia pel canal de revocació de la sessió, [[0030-protocol-websocket-i-revocacio-per-pub-sub]]). Esborrar la sortida no revoca (deute, [[0038-xat-per-sortida-sala-generalitzada-i-participants]]).

## Flux d'un missatge

```mermaid
sequenceDiagram
    participant C as Client emissor
    participant H as ChatWsHandler
    participant S as ChatService
    participant L as Límit (Redis)
    participant R as SqlChatRepository (PostgreSQL)
    participant P as PubSub (Redis)
    participant O as Altres connexions

    C->>H: message {text, client_message_id}
    H->>S: send_message(user, target, text, key, origin)
    S->>R: require_target + accés (subscripció o participació)
    S->>R: find_by_client_id
    alt ja desat (reintent)
        S-->>H: missatge desat (republica si és aprovat, no ocult i fa més de 10 s)
    else nou
        S->>L: hit(user) ratelimit:chat:user
        S->>R: add_message (INSERT ... ON CONFLICT DO NOTHING RETURNING + encua a moderation_queue si insereix, una transacció)
        S-->>H: missatge desat (pending, sense publicar)
    end
    H-->>C: ack {id, sent_at, moderation_status}
    Note over R,P: més tard, ModerationWorker (allow)
    R->>P: ChatApprovalListener → ApprovedMessagePublisher: publish room:chat:event:id (o chat:outing:id), from null
    P-->>O: frame message (sense client_message_id), també a l'autora
    R->>P: ApprovedMessagePublisher: publish direct-user:id de cada membre
    P-->>O: frame chat.activity {room} (TG-865)
```

Cada pas s'atura al primer error i el client rep un frame `error` amb el `code`. Un enviament nou ja no publica (TG-81): `PUBSUB_UNAVAILABLE` només el poden donar el reintent d'un missatge aprovat (si falla la guarda de republicació o la publicació) i el límit de freqüència si Redis no respon. La publicació del worker és best effort: si falla, es registra sense contingut, el missatge queda a l'historial i un reintent del client el torna a publicar. El client descarta els duplicats per `id`.

## Configuració

Només els noms de les variables, mai els valors (valors per defecte al codi i a `backend/.env.example`):

- `CHAT_RATE_LIMIT_MESSAGES` (10) i `CHAT_RATE_LIMIT_WINDOW_SECONDS` (10): missatges permesos per usuari i finestra.
- `CHAT_MESSAGE_MAX_LENGTH` (1000, entre 1 i 1000).
- Les del WebSocket (`WS_*`) són a [[0030-protocol-websocket-i-revocacio-per-pub-sub]].

Claus i canals de Redis a [[redis]]; taules a [[postgres]] i [[model-de-domini#Persistència del xat]].

## Xat de sortida (TG-668)

La sala és la mateixa entitat (`ChatRoom`) i la mateixa taula (`chat_rooms`) que la d'esdeveniment: `RoomTarget` (`kind`, `ref_id`) diu de què penja, i `ChatService` hi aplica les mateixes regles (idempotència, límit, encuament per moderar, historial, difusió en aprovar). L'**accés** depèn del tipus: subscripció per als esdeveniments, participació (`outing_participants`, port `OutingParticipation`) per a les sortides. Una participant que deixa la sortida perd l'accés a l'historial i la sala es tanca als seus sockets oberts. Model, migracions i deute (excepció d'import-linter, esborrat sense revocació, `downgrade`) a [[0038-xat-per-sortida-sala-generalitzada-i-participants]]; taules a [[postgres]]; participació a [[api#Sortides d'observació (TG-629)]]; client a [[frontend#Xat de sortida i participació (TG-668)]].

## Xat directe (TG-65, en curs)

El xat directe té mòdul propi `app/{domain,application,infrastructure}/direct_chat/`; les consultes i els endpoints són a [[api#Xat directe (TG-65)]] i el model a [[model-de-domini#Xat directe (domini implementat)]]. No hi ha moderació síncrona (TG-81): el missatge es desa `pending` i s'encua; el push el fa `FcmPushNotifier` (TG-73, [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]).

L'enviament valida participant, bloqueig, text, idempotència i límit; desa missatge, outbox i fila de la cua de moderació en una transacció. Un despachador en el cicle de vida de l'app publica i reintenta; l'ack significa acceptació durable, no entrega. Des de la 5/8 de TG-81 l'outbox espera el veredicte: les entrades de missatges `pending` no entren al lot, només es lliura i es notifica l'aprovat, i un missatge `in_review` es tanca com a lliurat sense lliurar ni push (com un ocult). L'historial, la previsualització i els no llegits de la llista de converses mostren als altres només l'aprovat. El consumidor deduplica per id perquè es pot publicar més d'una vegada. Si el bloqueig es completa abans del despatx, no es publica el missatge pendent. Vegeu [[0034-outbox-xat-directe]] (acceptada).

Redis `PUBLISH` dona el nombre de subscripcions al canal intern del destinatari en aquell instant; només si és zero es crida `FcmPushNotifier` (push FCM, TG-73), en mode best effort. És una instantània, no una confirmació que el dispositiu hagi rebut el missatge. Si una publicació falla o supera el timeout del socket Redis, l'entrada queda pendent per reintentar; un resultat desconegut pot produir duplicats. El canal del remitent es publica separadament i s'exclou l'eco de la connexió d'origen.

`dm.typing` (a l'abast de TG-65 per acceptació del PO) s'autoritza a `DirectChatService.typing_recipient` (participant i bloqueig en tots dos sentits) i es difon només al destinatari pel canal `direct-user:<user_id>`; té un límit de freqüència propi i és efímer: no forma part de l'historial.

Des de la 6/8 de TG-81, `direct-user:<user_id>` ja no és només del directe: és el canal privat de la persona. Hi arriba també la trama `moderation.status`, que avisa l'autora del veredicte dels seus missatges (xat d'esdeveniment, de sortida i directe) i publicacions. Com que cada socket ja hi està subscrit en autenticar-se, l'avís arriba sigui on sigui de l'app. Contracte a [[api#Estat de moderació a l'API (TG-81, tasca 6/8)]] i qui l'envia a [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]]. Des de TG-865 també hi arriba `chat.activity`, que avisa cada membre d'una sala d'esdeveniment o de sortida que hi ha un missatge aprovat nou, perquè la llista de xats es torni a llegir ([[0030-protocol-websocket-i-revocacio-per-pub-sub#Actualització (TG-865)]]). El backend de TG-65 és a la pila de PR (PR 151 per a l'API i el WebSocket); la disponibilitat del client s'ha de verificar amb la seva pila.

## Fotos als missatges (TG-949)

Un missatge (de sala, de sortida o directe) pot portar una foto, sola o amb text ([[0053-fotos-als-xats|ADR-0053]]). L'app puja la foto a `POST /api/chat/images` (JPEG, PNG o WebP fins a 5 MB, recodificada a `/media/chat/<uuid>.jpg|png`) i envia el frame `message` o `dm.send` amb `image` (la referència) i el `client_message_id`. La cua persistent del client (ADR-0046) puja la foto una sola vegada i reintenta el frame. Les respostes i els frames porten `image_url` (el frame només si hi ha foto); un missatge ocultat no el porta. La llista de converses porta `last_message_has_image`. Només qui ha pujat la foto la pot enviar (registre a Redis amb TTL, `CHAT_IMAGE_UPLOAD_TTL_SECONDS`, 6 h; si no, `CHAT_IMAGE_NOT_UPLOADED`). **Les fotos no passen per moderació d'imatge** (US de seguiment TG-959); el worker aprova sense avaluar un missatge de xat sense text (excepció temporal limitada als xats). Les fotos es serveixen a `/media/chat/...` sense autenticació (ADR-0053). Configuració: `CHAT_IMAGE_RATE_LIMIT` (10) i `CHAT_IMAGE_RATE_LIMIT_WINDOW_SECONDS` (60), `MEDIA_ROOT`.

## Decisions relacionades

- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]
- [[0038-xat-per-sortida-sala-generalitzada-i-participants]]
- [[0030-protocol-websocket-i-revocacio-per-pub-sub]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0005-redis-nomes-com-a-cache-lazy]]
- [[0006-postgresql-postgis-font-de-veritat]]
- [[0018-errors-rfc-9457-amb-codis-estables]]
- [[0023-convencions-del-model-de-dades]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada]]

## US de Taiga relacionades

- TG-64 (xat d'esdeveniment)
- TG-654 (idempotència i reintents)
- TG-469 (pantalles del xat i autor als missatges)
- TG-470 (documentació)
- TG-668 (xat per sortida)
- TG-865 (llista de xats en temps real)

## Repositori i mutation testing (TG-469)

- `page` no consulta els autors (`users`) si la pàgina és buida; si no, fa una sola consulta addicional pels autors distints.
- `add_message` fa `INSERT … ON CONFLICT DO NOTHING RETURNING`: si l'`INSERT` guanya, retorna la fila amb el nom d'autor que ja té el missatge, sense rellegir-la; només en cas de conflicte (reenviament idempotent o reintent concurrent) rellegeix la fila desada amb el `JOIN` a `users`.
- **Mutation (mesurat amb Docker, no amb l'script de CI):** domini del xat 100 % i `chat_service.py` 79,57 %. S'ha executat `mutmut` sobre una còpia amb la configuració apuntant a `app/application/chat`; l'script de CI (`scripts/run_mutmut_diff.py`) només muta `app/domain`, de manera que la capa d'aplicació no la cobreix la CI.

## Estat d'implementació

en curs: backend implementat (REST, WebSocket, persistència, límit de freqüència, idempotència). Des de TG-81 no hi ha moderació síncrona: el missatge es desa `pending` i s'encua, el worker l'avalua (4/8) i només es difon i es mostra als altres l'aprovat (5/8). Des de la 6/8, el REST, els acks i les trames porten `moderation_status`, i l'autora rep `moderation.status` en cada veredicte. El client és a [[frontend#Xat d'esdeveniment: API i hooks (TG-64)]].

## Enllaços

- [[0053-fotos-als-xats]], [[api]], [[redis]], [[postgres]], [[moderation]], [[backend-hexagonal]]
