---
titol: "ADR-0038: Xat per sortida, sala de xat generalitzada i participants de sortida"
tipus: adr
estat: proposada
data: "2026-12-01"
us: ["TG-668"]
font: "US TG-668 de Taiga; codi a backend/app/{domain,application,infrastructure}/{chat,outings,realtime}, migracions b7d3f1a9c205 i c9a4e7d1b538 i backend/pyproject.toml (import-linter); frontend/src/features/{chat,outings}; ADR-0033, ADR-0030 i ADR-0034"
etiquetes: [adr, backend, frontend, xat, sortides, websocket, postgres]
---

# ADR-0038 · Xat per sortida, sala de xat generalitzada i participants de sortida

## Context

Les sortides d'observació (TG-629) només tenien autora: qualsevol sessió les llegia, però ningú hi «participava». TG-668 demana un xat per sortida i el criteri és que **només hi accedeixen els participants**: calia un concepte de participant que no existia, i una sala de xat que no depengués només d'un esdeveniment. El xat d'esdeveniment ([[0033-xat-per-esdeveniment-sala-missatge-i-flux]]) tenia la sala lligada a `event_id` (taula `event_chat_rooms`), l'accés per subscripció i el prefix de sala `chat:event:` al protocol WebSocket ([[0030-protocol-websocket-i-revocacio-per-pub-sub]]). El xat directe ([[0034-outbox-xat-directe]]) té el seu propi model i no és reutilitzable aquí.

## Decisió

**Participants de sortida.**

- Taula `outing_participants` (`outing_id`, `user_id`, `joined_at`; clau primària `(outing_id, user_id)`; FK a `outings` i a `users`, totes dues `ON DELETE CASCADE`; índex `ix_outing_participants_user_id`). Migració `b7d3f1a9c205`, que a més hi afegeix l'autora de cada sortida ja existent.
- L'autora és participant des del primer moment: `OutingService.create` l'hi apunta en crear la sortida.
- API: `PUT /api/outings/{id}/participation` (apunta's; idempotent: 201 si és nova, 200 si ja hi era; sense cos) i `DELETE /api/outings/{id}/participation` (deixa-la; idempotent, 204). `409 OUTING_AUTHOR_CANNOT_LEAVE` si ho fa l'autora: l'ha d'esborrar. `404 OUTING_NOT_FOUND` si no existeix. La resposta de sortida porta `is_participant`, calculat amb una sola consulta per pàgina (`OutingService.participating`).
- Ports `OutingParticipants` (domini d'outings) i `OutingParticipation` (domini de xat, només `is_participant`), amb l'adaptador `SqlOutingParticipantRepository`.

**Sala de xat generalitzada.**

- `event_chat_rooms` passa a `chat_rooms` (migració `c9a4e7d1b538`): `event_id` és nullable, s'hi afegeix `outing_id` (FK a `outings` `ON DELETE CASCADE`, `UNIQUE`) i un `CHECK` `ck_chat_rooms_exactly_one_target` que obliga que **exactament un** dels dos estigui informat. Les files i els missatges existents no canvien.
- Domini: value object `RoomTarget` (`kind` `event` o `outing`, `ref_id`; `room_name` dona el nom de la sala) i entitat `ChatRoom` (substitueix `EventChatRoom`), amb `kind` i `target` derivats. `ChatRepository` treballa per objectiu (`require_target`, `get_or_create_room(target)`).
- **Accés per tipus** (`ChatService._has_access`): els esdeveniments, subscriptors; les sortides, participants. Sense accés, `403 FORBIDDEN` i no es crea res.
- **Protocol WebSocket:** les sales de sortida són `chat:outing:<outing_id>` (prefix `CHAT_OUTING_ROOM_PREFIX`). El mateix `ChatWsHandler` es registra dues vegades a `get_room_handlers`, una per prefix, amb el paràmetre `kind`. Els frames, els errors i el flux d'enviament són els de [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]; `OUTING_NOT_FOUND` té estat 404 als frames d'error de sala.
- **REST:** `PUT /api/outings/{outing_id}/chat/room` i `GET /api/outings/{outing_id}/chat/messages`, paral·lels als d'esdeveniment. `GET /api/chat/rooms` torna ara les sales dels esdeveniments subscrits **i** de les sortides on es participa. `ChatRoomResponse` guanya `kind` (`event` o `outing`) i `outing_id`, i `event_id` pot ser `null`: és un canvi de contracte compatible per als clients que només llegeixen sales d'esdeveniment, però no per als que assumeixen que `event_id` sempre hi és.
- `list_rooms_of` fa una sola consulta: parteix de les sales de la usuària (`UNION ALL` de les d'esdeveniments subscrits i les de sortides on participa) i hi enganxa l'últim missatge amb `LEFT JOIN LATERAL`, com abans.
- **Revocació en deixar la sortida:** `OutingService.leave` publica `{"room": "chat:outing:<id>"}` al canal `room_revocation_channel(google_sub)` del pub/sub ([[0030-protocol-websocket-i-revocacio-per-pub-sub]]), i l'API tanca la sala dels sockets oberts de la persona. És *best effort*: si el pub/sub falla (`ExternalServiceError`), només es registra un avís i la baixa ja és feta.
- **Frontend:** ruta `/chat/outing/[outingId]`, que `ChatRoomScreen` serveix amb la mateixa peça que el xat d'esdeveniment; la llista de xats barreja les dues menes de fila (`kind`); la pantalla de la sortida ofereix apuntar-s'hi, deixar-la (no l'autora) i obrir el xat. Detall a [[frontend#Xat de sortida i participació (TG-668)]].

## Conseqüències

### Positives

- Un sol model, una sola taula de sales i un sol `ChatService`: el xat de sortida reutilitza idempotència, límit de freqüència, moderació, històric i difusió.
- Integritat referencial real: el `CHECK` i les dues FK impedeixen sales òrfenes o amb dos objectius; esborrar la sortida n'esborra la sala i els missatges.
- El protocol WebSocket només creix amb un prefix; el client escull la sala pel nom.
- L'accés és una regla del servei, no del transport: REST i WebSocket l'apliquen igual.

### Negatives (assumides)

> [!warning] Deute i excepcions registrats
> Es documenten aquí perquè no es perdin; cap no bloqueja la US.

- **Excepció d'import-linter.** `backend/pyproject.toml` afegeix un `ignore_imports` al contracte de «no importar altres funcionalitats»: `app.application.outings.outing_service -> app.domain.realtime.models`. `OutingService.leave` necessita `chat_outing_room` i `room_revocation_channel` per anunciar la sala perduda. És una excepció puntual del contracte d'arquitectura, no una regla nova.
- **Esborrar la sortida no revoca.** `DELETE /api/outings/{id}` fa caure la sala i els missatges per la cascada, però no publica cap revocació: els sockets oberts continuen subscrits a una sala que ja no existeix fins que es tanquin. Només `leave` revoca.
- **El `downgrade` de `c9a4e7d1b538` elimina les sales de sortida** (`DELETE FROM chat_rooms WHERE outing_id IS NOT NULL`) i, per cascada, els seus missatges, perquè no caben a l'esquema antic. Una tornada enrere perd aquest historial; el CD fa abans una còpia ([[0035-copies-de-seguretat-de-postgresql-al-cd]]).
- **Atomicitat no garantida en crear la sortida.** `create` desa la sortida i després apunta l'autora a `outing_participants`, amb sessions i confirmacions separades. Si la segona operació falla, la sortida queda creada sense autora participant (i sense accés al seu xat) fins que ella hi faci `PUT participation`. No hi ha compensació ni transacció compartida.
- **`ChatRoomResponse` canvia de contracte** (`event_id` nullable, `kind` i `outing_id`): el frontend i l'OpenAPI s'han regenerat, però qualsevol altre client s'ha d'adaptar.

## Alternatives descartades

- **Slice paral·lel `outing_chat`** (taules, servei, ports i handler propis, copiant el del xat d'esdeveniment): duplica idempotència, límit, moderació i historial, i qualsevol correcció s'hauria d'aplicar dues vegades. Es va preferir generalitzar la sala.
- **Port `RoomRevocation` en lloc de l'`ignore_imports`:** hauria evitat l'excepció d'import-linter (el servei de sortides dependria d'un port propi i un adaptador publicaria al canal de revocació). Es va descartar per no afegir una abstracció per a un únic ús; queda com a camí de neteja si l'excepció creix.

## US de Taiga relacionades

- TG-668 (xat per sortida)

## Enllaços

[[0033-xat-per-esdeveniment-sala-missatge-i-flux]] · [[0030-protocol-websocket-i-revocacio-per-pub-sub]] · [[0034-outbox-xat-directe]] · [[0018-errors-rfc-9457-amb-codis-estables]] · [[0023-convencions-del-model-de-dades]] · [[0028-tdd-estricte-i-politica-de-testing-avancada]] · [[chat]] · [[postgres]] · [[model-de-domini]] · [[api]] · [[frontend]]
