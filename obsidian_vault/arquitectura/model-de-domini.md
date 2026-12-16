---
titol: "Model de domini"
tipus: arquitectura
estat: vigent
data: "2026-12-15"
us: ["TG-85", "TG-40", "TG-70", "TG-113", "TG-45", "TG-135", "TG-351", "TG-60", "TG-56", "TG-628", "TG-629", "TG-53", "TG-64", "TG-58", "TG-654", "TG-51", "TG-399", "TG-400", "TG-469", "TG-470", "TG-65", "TG-73", "TG-669", "TG-668", "TG-80", "TG-75", "TG-78", "TG-740", "TG-55", "TG-96", "TG-66", "TG-81", "TG-68", "TG-812", "TG-859"]
font: "incepció 2 §7 (diagrama de classes UML, inc2_18.png); Taiga: backlog (llistat de US, 2026-10-07); decisions de Raquel a TG-351, tasca #474 (09/11/2026); TG-50 i ADR-0031 (10/11/2026); TG-56, tasques #537 a #541 (decisió de l'equip: el dia de la ratxa és UTC, 11/11/2026); TG-628, tasques #630 a #635 (17/11/2026); TG-53, tasques #557 a #560 i decisions de la persona responsable (17/11/2026); TG-64, tasques #448 i #450 (persistència del xat, 18/11/2026); TG-58, tasques #570 a #573 (motor de fites, 18/11/2026); TG-654 (client_message_id a chat_messages, 2026-11-19); TG-51, tasques #549 a #551 (llistat filtrable, 19/11/2026); TG-399 i TG-400 (domini del xat directe, 2026-11-21); TG-469 (autor {id, name} al missatge del xat, 2026-11-21); TG-470 (autor als missatges, ADR-0033, 2026-11-20); TG-65 i backend/app/infrastructure/direct_chat (23/11/2026); TG-70, tasques #495, #496, #498 i #499 (zones d'observació, 2026-11-25); TG-73 i backend/app/domain/devices (30/11/2026); TG-669 i backend/app/application/users (01/12/2026); TG-668 i ADR-0038 (01/12/2026); TG-75 i ADR-0040 (02/12/2026); TG-78 i backend/app/domain/users, migració add_user_suspension (04/12/2026); TG-740 (ocultar el contingut denunciat, 03/12/2026); TG-55 i ADR-0043 (04/12/2026); TG-96 i ADR-0044 (imatges de les publicacions, 03/12/2026); TG-81 (#707): backend/app/domain (05/12/2026); TG-81 (#708): backend/app/infrastructure (migració a3f1c9d2b845, repositoris i cua) i backend/app/domain/moderation (06/12/2026); TG-81 (#709): encuament en la mateixa transacció i fora la moderació síncrona (07/12/2026); TG-81 (#712): estat de moderació a l'API i pending_revision per a l'autora (08/12/2026); TG-68, tasques #836 a #841 i decisions de la persona responsable (07/12/2026), branca feature/TG-68-Publicacions-de-24-hores-backend; TG-812 (#844–#848, ADR-0049, 11/12/2026); TG-859 (#897–#901, feed general, m'agrada i comentaris, migració f8b4e2a1c9d3, 14/12/2026)"
etiquetes: [arquitectura, domini, uml, model]
---

# Model de domini

Classes del diagrama UML de la incepció 2 (§7), agrupades pels seus quatre paquets.

> [!warning] Pot canviar
> Les classes i relacions representades poden canviar al llarg del projecte (així ho diu la incepció 2).

> [!note] Lectura del diagrama
> Els atributs i les etiquetes de relació s'han transcrit tal com es llegeixen a la imatge. Les multiplicitats d'alguns extrems no es llegeixen amb claredat (línies que se solapen al voltant de `User`); aquí només es llisten les que es veuen bé i la resta es dona sense multiplicitat.

> [!info] Implementat: usuari
> `User` ja té taula i entitat (TG-135), amb més atributs que el diagrama; vegeu [[#Usuari (implementat)]].

> [!info] Implementat: ratxa diària
> `DailyStreak` ja té entitat, taula i endpoints (TG-56); vegeu [[#Ratxa diària (implementat)]].

> [!info] Implementat: fites
> `Achievement` i `UserAchievement` ja tenen entitats, taules, catàleg de 34 fites i el motor que les desbloqueja (TG-58); vegeu [[#Fites (implementat)]].

> [!info] Implementat: zones d'observació
> `ObservationZone` ja té entitat, taula i consulta per proximitat (TG-70), amb `name` afegit al diagrama; vegeu [[#Zona d'observació (implementat al backend)]].

## Gamificació

| Classe | Atributs |
|---|---|
| `Achievement` | `achievementId: ID`, `name: String`, `description: String` |
| `UserAchievement` | `unlockedAt: DateTime` |
| `DailyQuiz` | `quizDate: Date`, `language: String` |
| `QuizResult` | `resultId: ID`, `score: Integer`, `completedAt: DateTime` |
| `DailyStreak` | `streakId: ID`, `currentCount: Integer`, `lastActivityDate: Date` |

## Usuaris i esdeveniments

| Classe | Atributs |
|---|---|
| `User` | `userId: ID`, `preferredLanguage: String`, `role: String`, `accountStatus: String` |
| `DeviceRegistration` | `deviceToken: String` |
| `EventSubscription` | `subscriptionId: ID`, `createdAt: DateTime` |
| `AstronomicalEvent` | `eventId: ID`, `type: String`, `dateTime: DateTime`, `latitude: Decimal`, `longitude: Decimal` |
| `ObservationZone` | `zoneId: ID`, `latitude: Decimal`, `longitude: Decimal`, `cloudCoverage: Decimal`, `lightPollution: Decimal`, `recommendationScore: Decimal` |
| `APOD` | `apodDate: Date`, `title: String`, `explanation: String`, `mediaType: String` (`image`/`video`), `mediaUrl: String`, `copyright: String` (opcional) |

## Notificacions i moderació

| Classe | Atributs |
|---|---|
| `ContentReport` | `reportId: ID`, `status: String`, `createdAt: DateTime`; implementat a TG-80: vegeu [[#Denúncia de contingut (implementat)]] |
| `Notification` | `notificationId: ID`, `notificationType: String`, `scheduledAt: DateTime` |
| `NotificationPreference` | `preferenceId: ID`, `eventType: String`, `dateCriteria: String`, `proximityCriteria: String` |

## Comunitat i missatgeria

| Classe | Atributs |
|---|---|
| `EventChatRoom` | `roomId: ID` |
| `DirectConversation` | `conversationId: ID` |
| `ChatMessage` | `messageId: ID`, `text: String`, `sentAt: DateTime` |

## Relacions principals

Etiquetes tal com apareixen al diagrama:

- `Achievement` 1 — 0..* `UserAchievement` («fita»); `User` — `UserAchievement` («fites desbloquejades»).
- `DailyQuiz` 1 — 0..* `QuizResult` («resultats»); `User` — `QuizResult` («obté»).
- `User` — `DailyStreak` («registre d'activitat»).
- `User` 1 — 0..* `DeviceRegistration` («dispositius»); `User` — `User` («segueix»).
- `User` — `EventSubscription` («subscripcions»); `EventSubscription` 0..* — 1 `AstronomicalEvent` («esdeveniment»).
- `User` 1 — 0..* `ContentReport` («crea denúncies»); `User` 1 — 0..* `Notification` («rep»); `User` 1 — 0..* `NotificationPreference` («preferències»).
- `AstronomicalEvent` 1 — 0..1 `EventChatRoom` («sala de xat»).
- `EventChatRoom` 1 — 0..* `ChatMessage` («historial»); `DirectConversation` 1 — 0..* `ChatMessage` («historial»).
- `User` — `EventChatRoom` («participa»); `User` — `ChatMessage` («envia»); `User` 2 — 0..* `DirectConversation` («participants»: 2 usuaris per conversa).
- No s'assigna amb certesa: les tres multiplicitats «1» de la part superior de `User`, l'extrem `User` de les relacions «fites desbloquejades», «obté», «registre d'activitat» i «subscripcions», les de les tres línies llargues de la part inferior (`User` amb `EventChatRoom`, `ChatMessage` i `DirectConversation`, més enllà del «2» ja indicat) i la de l'autorelació «segueix». Es donen sense multiplicitat.
- `ObservationZone` i `APOD` apareixen al paquet «Usuaris i esdeveniments» sense cap relació dibuixada.

## Usuari (implementat)

Entitat `app/domain/users/models.py`; taules a `app/infrastructure/users/tables.py` (migració `create_users`). Convencions: [[0023-convencions-del-model-de-dades]].

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7, clau primària interna |
| `email` | únic, en minúscules; mai clau |
| `display_name`, `avatar_url` | opcionals (perfil de Google) |
| `preferred_language` | `ca` (per defecte), `es`, `en` |
| `role` | `user` (per defecte), `moderator`, `admin` |
| `status` | `active` (per defecte), `suspended`, `banned` |
| `created_at`, `last_login_at` | `timestamptz` |
| `deleted_at` | nul = actiu; soft delete |
| `suspension_reason` | motiu de la suspensió vigent, 1 a 500 caràcters (`CHECK suspension_reason_length`); nul si no és suspès (TG-78) |
| `suspended_at` | `timestamptz`; quan es va suspendre; nul si no és suspès (TG-78) |
| `suspended_by` | FK a `users.id` (`ON DELETE SET NULL`): administrador que el va suspendre; nul si no és suspès o si l'administrador s'ha esborrat (TG-78) |

`user_identities(provider, subject, user_id, created_at)`: identitat externa (`google_sub` = `subject`), PK `(provider, subject)`, FK a `users`. A l'entitat de domini, `google_sub` és un camp de `User`; el repositori ho mapeja.

**Canvi d'idioma (TG-92):** `PATCH /api/users/me` amb cos `{preferred_language}` (`ca`, `es` o `en`) canvia l'idioma preferit de qui té la sessió i retorna el perfil actualitzat com `GET /api/users/me`. L'usuari surt sempre de la sessió (`session.sub`), mai de la ruta ni del cos: els camps extra del cos (`id`, `email`, `role`) s'ignoren. Errors amb codi estable ([[0018-errors-rfc-9457-amb-codis-estables]]): 401 `INVALID_SESSION` sense sessió, 403 si el compte és suspès o esborrat, 422 `VALIDATION_ERROR` amb un valor no vàlid, `null` o absent, i 400 si el cos no es pot llegir. `User.change_language()` retorna una còpia amb l'idioma nou; el port `save_preferred_language` fa un `UPDATE` per clau primària (com `save_last_login`) i `UserService.update_language()` comparteix les comprovacions d'estat amb `get_profile`. Sense migració: la columna ja existia (TG-45). L'app el fa servir des de [[frontend#Selector d'idioma i preferència (TG-92)]].

### Suspensió de comptes (TG-78)

Un administrador suspèn i reactiva comptes des del panell ([[frontend#Gestió d'usuaris (TG-78)]]). Contracte dels endpoints a [[api#Administració d'usuaris (TG-78)]].

- **Migració** `b7d2e5f8a031` (penja de `e5a2c8f1b7d3`): afegeix els tres camps de la taula, la FK amb `ON DELETE SET NULL` i el `CHECK` de la longitud del motiu. Upgrade i downgrade provats ([[0023-convencions-del-model-de-dades]]). No hi ha cap `CHECK` que obligui que els tres camps siguin tots nuls o tots plens: la coherència la garanteix el domini, que és l'únic que els escriu.
- **Domini** (`app/domain/users/models.py`): `User.suspend(reason, by, at)` i `User.reactivate()` retornen una còpia (l'entitat és immutable). `suspend` aplica les regles en aquest ordre: compte esborrat o `banned` (`ACCOUNT_NOT_SUSPENDABLE`), ja suspès (`ACCOUNT_ALREADY_SUSPENDED`), un mateix (`CANNOT_SUSPEND_SELF`), un altre administrador (`CANNOT_SUSPEND_ADMIN`) i, al final, el motiu. El motiu és text escrit per una persona: es neteja amb `clean_user_text` ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]), que conserva salts de línia i tabulacions, treu els caràcters de control i els invisibles perillosos i no el retalla mai; sense text visible és `SUSPENSION_REASON_EMPTY` i amb més de 500 caràcters un cop net, `SUSPENSION_REASON_TOO_LONG`. `reactivate` esborra els tres camps, és idempotent amb un compte `active` i refusa un `banned` amb `ACCOUNT_NOT_SUSPENDABLE`.
- **Servei** (`UserAdminService`): llegeix el compte i, si és esborrat o no existeix, respon 404 `USER_NOT_FOUND` abans d'aplicar cap regla del domini. Desa **primer** la suspensió amb una escriptura condicionada a l'estat que ha llegit (`save_suspension(user, estat_esperat)`); si un altre procés l'ha canviat entremig, recarrega el compte, torna a aplicar la regla sobre l'estat nou i reintenta **una sola vegada**. Només després crida `SessionStore.revoke_all(google_sub)`.
- **Redis caigut:** si la revocació falla, la suspensió ja és desada, es registra un avís sense dades personals i la resposta continua sent 200: l'estat es llegeix de la base de dades a cada petició i el compte rep 403 `ACCOUNT_SUSPENDED`. El refresh token viu fins que caduca però no dona accés ([[0030-protocol-websocket-i-revocacio-per-pub-sub]]).
- **Traça** (ADR-0022): cada suspensió i reactivació registra l'acció, l'`id` de qui la fa, l'`id` de qui la rep i l'hora; mai el correu, el motiu ni el `google_sub`.
- **Sense historial:** reactivar esborra el motiu i només hi ha la suspensió vigent. Un historial seria una US a part. No es restauren sessions en reactivar: la persona torna a iniciar sessió.
- **Estat `banned`:** existeix i es llista i es filtra, però cap US de l'sprint 3 l'assigna.

## Xat d'esdeveniment (domini implementat)

Entitats a `app/domain/chat/models.py`, ports a `app/domain/chat/ports.py` i codis a `app/domain/chat/errors.py` (US #64). La persistència (TG-448 i TG-450; vegeu [[#Persistència del xat]]), l'API REST i el WebSocket són implementats; el component és a [[chat]] i les decisions a [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]. Els atributs concreten els del diagrama: `roomId` és `id` i `messageId` és `id`.

| Entitat | Camps | Notes |
|---|---|---|
| `RoomTarget` | `kind` (`event` o `outing`), `ref_id` | value object (TG-668): de què penja una sala; `room_name` dona `chat:event:<id>` o `chat:outing:<id>` |
| `ChatRoom` | `id` (UUIDv7), `event_id` o `outing_id` (exactament un), `created_at` | una sala com a màxim per esdeveniment i per sortida (0..1); immutable; substitueix `EventChatRoom` (TG-668) |
| `ChatAuthor` | `id`, `name` | autor d'un missatge: `name` és el `display_name` del perfil i pot ser `null`; mai el correu (TG-469) |
| `ChatMessage` | `id` (UUIDv7), `room_id`, `author` (`ChatAuthor`), `text`, `sent_at`, `client_message_id` | immutable; el servidor assigna `id` i `sent_at` (UTC); `client_message_id` és la clau d'idempotència del client (TG-654) i no s'exposa a l'API |

Regles del text: es retallen els espais dels extrems i s'eliminen els caràcters de control (`Cc`; el NUL fa fallar PostgreSQL), els surrogats (`Cs`) i els separadors de línia i de paràgraf (`Zl`, `Zp`), excepte el salt de línia i la tabulació. A més, s'eliminen només els invisibles perillosos, que són els de la propietat Unicode `Default_Ignorable_Code_Point` (UCD 18) menys els benignes: bidi embeddings, overrides i isolates, zero-width space, word joiner, guionet suau, fillers de hangul, selectors de variació que no són d'emoji i tots els tags (poden amagar text ASCII). Es conserven ZWJ i ZWNJ (emojis compostos i alguns scripts), LRM, RLM i ALM (marques direccionals d'un sol caràcter), els selectors d'emoji `FE0E`/`FE0F` i, de les tag sequences, només les banderes d'Anglaterra, Escòcia i Gal·les. No s'elimina cap caràcter pel fet de ser no assignat (`Cn`): els emojis nous passen encara que la versió d'Unicode de Python no els conegui. Un text amb només marques invisibles (o el braille en blanc) és buit. Efecte acceptat per l'equip (11/11/2026): l'escriptura mongola (selectors de variació i separador de vocal) i els selectors de variació ideogràfics perden aquests caràcters. Un cop net, buit dona `CHAT_MESSAGE_EMPTY` i de més de 1000 caràcters `CHAT_MESSAGE_TOO_LONG`; mai es trunca. No hi ha rebuig per moderació: el missatge es desa `pending` i el modera la cua (TG-81, [[#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]).

Ports: `ChatRepository` (sales, missatges, `require_target(target: RoomTarget)`, que comprova que l'esdeveniment o la sortida existeix, i pàgina d'històric amb ordre i cursor exclusiu `(sent_at, id)`), `SendRateLimiter`, `RepublishGuard` (anti-inundació dels reintents) `EventSubscriptions` (`is_subscribed(user_id, event_id)`, que compleix `SqlEventSubscriptionRepository` de TG-53; vegeu [[#Subscripció a un esdeveniment (implementat al backend)]]) i `OutingParticipation` (l'accés a la sala d'una sortida, TG-668). El cursor públic codifica data i id en base64url. El servei desa el missatge amb `ChatRepository.add_message` i no el publica: des de la 5/8 el publica el worker quan l'aprova ([[#Difusió i lectures (TG-81, tasca 5/8)]]), al `PubSub` de `domain/shared/ports.py`, al canal `room:chat:event:<event_id>` (sala `chat:event:<event_id>` segons [[0030-protocol-websocket-i-revocacio-per-pub-sub|ADR-0030]]), amb un sobre `{from: null, frame}`. Abans de desar, el servei limita la freqüència per usuari; no modera (TG-81): el repositori desa el missatge `pending` i l'encua en la mateixa transacció. `PUBSUB_UNAVAILABLE` el donen el límit de freqüència si Redis no respon i el reintent d'un missatge aprovat si falla la guarda de republicació o la publicació (el missatge queda desat i surt a l'històric). El servei comprova l'existència amb `require_target` (404), després la subscripció (403) i només aleshores crea la sala. No hi ha atomicitat entre PostgreSQL i Redis; els reintents i els duplicats es resolen amb `client_message_id` i la identitat de connexió (`from` del sobre) amb TG-459 i TG-654 ([[0033-xat-per-esdeveniment-sala-missatge-i-flux]]).

### Persistència del xat

Taules a `app/infrastructure/chat/tables.py` (migració `b3e9a6d2c581_create_chat`, darrere de la de `event_subscriptions`) i adaptador `SqlChatRepository` a `app/infrastructure/chat/repository.py` (TG-448 i TG-450). Segueix [[0023-convencions-del-model-de-dades]] i [[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]] (només paràmetres lligats).

| Taula | Camps | Restriccions i índexs |
|---|---|---|
| `chat_rooms` (abans `event_chat_rooms`, TG-668) | `id` (UUIDv7), `event_id` (nullable), `outing_id` (nullable), `created_at` | `event_id` FK a `astronomical_events` i `outing_id` FK a `outings`, totes dues `ON DELETE CASCADE` i `UNIQUE` (una sala com a màxim per objectiu); `CHECK` que exactament un dels dos sigui no nul (migració `c9a4e7d1b538`, [[0038-xat-per-sortida-sala-generalitzada-i-participants]]) |
| `chat_messages` | `id` (UUIDv7), `room_id`, `author_id`, `text` (`varchar(1000)`), `sent_at` (`timestamptz`), `client_message_id` (`uuid`, `NOT NULL`, el genera el client; TG-654) | FK a la sala i a `users`, totes dues `ON DELETE CASCADE`; `UNIQUE(author_id, client_message_id)` (idempotència dels reenviaments, [[0030-protocol-websocket-i-revocacio-per-pub-sub]]); `CHECK length(text) >= 1` (xarxa de seguretat sobre el domini; el màxim el dona el tipus); índex `(room_id, sent_at DESC, id DESC)` per a l'històric i índex per `author_id` per a la cascada en esborrar un usuari |

- `sent_at` té `server_default now()` (ADR-0023), però el domini sempre envia el valor: l'ordre del cursor en depèn.
- `get_or_create_room(target)` fa `INSERT ... ON CONFLICT (event_id | outing_id) DO NOTHING RETURNING` (la columna depèn del `RoomTarget`) i, si no retorna res, rellegeix la sala: dues peticions alhora deixen una sola fila. Si l'esdeveniment no existeix (o s'esborra a mig camí), `NotFoundError(EVENT_NOT_FOUND)`; si és la sortida, `OUTING_NOT_FOUND`.
- `page` demana `limit + 1` files, ordenades per `(sent_at, id)` descendent i estrictament anteriors al cursor; el `next_cursor` és el de l'últim missatge retornat només si hi ha més files. Rebutja `limit < 1` (el servei ja valida 1..50).
- `list_rooms_of` és una sola consulta: parteix de les sales de la usuària (`UNION ALL` de les dels esdeveniments subscrits, amb `event_subscriptions`, i les de les sortides on participa, amb `outing_participants`; TG-668) amb l'últim missatge (`LEFT JOIN LATERAL`), per data de l'últim missatge descendent; les sales sense missatges van al final, per `created_at` descendent.
- `author {id, name}` (TG-469): el repositori uneix els missatges amb `users` per obtenir `display_name`; la pàgina fa una sola consulta addicional per als autors distints (cap si és buida; mai una per missatge) i `add_message` fa `INSERT … RETURNING` i només rellegeix amb el nom en cas de conflicte d'idempotència. A la taula només hi ha `author_id`.
- Errors: `OperationalError`, `InterfaceError` i `OSError` de la base de dades es tradueixen a `ExternalServiceError` amb el codi `DATABASE_UNAVAILABLE` (a `app/application/shared/error_codes.py`, patró 503 per als repositoris; vegeu [[0018-errors-rfc-9457-amb-codis-estables|ADR-0018]]). `add_message` només tradueix a `NotFoundError(CHAT_ROOM_NOT_FOUND)` (`app/application/chat/errors.py`) la violació de la FK `fk_chat_messages_room_id_chat_rooms` (la que deixa la migració `c9a4e7d1b538`; abans `fk_chat_messages_room_id_event_chat_rooms`); qualsevol altra `IntegrityError` (id repetit, `CHECK` del text, autor inexistent) no es tradueix. Els dos codis són al catàleg de `gestio-errors` i els exposa el router del xat (TG-455).

## Xat directe (domini implementat)

Entitats a `app/domain/direct_chat/models.py`, ports a `ports.py` i codis a `errors.py` (US #65, tasques #399 i #400). El servei, la persistència, els endpoints REST i el WebSocket són a la pila de PR de TG-65. El mòdul no importa cap altra feature ([[backend-hexagonal]]; contracte d'import-linter «The direct chat does not import other features»), per això no reutilitza `ChatMessage` ni els ports de `app/domain/chat`.

| Entitat | Camps | Notes |
|---|---|---|
| `DirectConversation` | `id` (UUIDv7), `user_a_id`, `user_b_id`, `created_at`, `user_a_read_at`, `user_b_read_at` | exactament 2 participants; immutable |
| `DirectMessage` | `id` (UUIDv7), `conversation_id`, `sender_id`, `text`, `sent_at`, `client_message_id`, `kind` (`text` o un missatge del minijoc, TG-97), `minigame_challenge_id` (només als del minijoc) | immutable; el servidor assigna `id` i `sent_at` (UTC); `client_message_id` és la clau d'idempotència, com al xat d'esdeveniment ([[0030-protocol-websocket-i-revocacio-per-pub-sub]]) |
| `UserBlock` | `blocker_id`, `blocked_id`, `created_at` | direccional: que A bloquegi B no implica que B bloquegi A |

- **Una conversa per parella:** la parella es desa ordenada (`user_a_id < user_b_id`), de manera que (A, B) i (B, A) són la mateixa clau. `DirectConversation.create(a, b)` ordena els ids; el constructor rebutja una parella desordenada. La base de dades reforça la regla amb una restricció única sobre la parella ordenada.
- **No llegits:** cada participant té una marca de llegit (`*_read_at`, buida al principi). `mark_read(user_id, at)` retorna una conversa nova i la marca no retrocedeix. Un missatge és no llegit per a un usuari si és de l'altre participant i posterior a la seva marca; `is_unread_for` rebutja (`VALIDATION_ERROR`) un missatge d'una altra conversa, i `mark_read` una data sense zona horària. El recompte és un `COUNT` agregat al repositori, sense comptadors desnormalitzats.
- **Text:** mateixes regles de neteja que el xat d'esdeveniment (`clean_user_text` i `has_visible_text` de `app/domain/shared/text.py`, vegeu [[#Xat d'esdeveniment (domini implementat)]]). Buit o de més de 1000 caràcters (`MESSAGE_MAX_LENGTH`) dona `VALIDATION_ERROR` (criteri 7 de #65); mai es trunca.
- **Errors del domini:** `CANNOT_MESSAGE_SELF` (parella amb un mateix usuari, també en bloquejar), `VALIDATION_ERROR` i `CONVERSATION_NOT_FOUND` ([[0018-errors-rfc-9457-amb-codis-estables|ADR-0018]]); qui no és participant rep `CONVERSATION_NOT_FOUND` (404) perquè no se li reveli que la conversa existeix. `DIRECT_IDEMPOTENCY_CONFLICT` (409, mateix `client_message_id` amb una altra conversa o un altre text; mateix patró que `CHAT_IDEMPOTENCY_CONFLICT` del xat d'esdeveniment), `USER_NOT_FOUND` (404, l'altre usuari no existeix o està esborrat) i `USER_BLOCKED` (403) s'han afegit amb el servei (TG-65, tasca #402); els textos ca/es/en són al catàleg de `gestio-errors`.
- **Ports:** `DirectConversationRepository` (`get_or_create` per parella, `get`, `mark_read_through`, `list_of`), `DirectMessageRepository` (`find_by_client_id`, `add` idempotent, que pot ajustar el `sent_at` retornat perquè sigui estrictament creixent per conversa, `page` amb cursor exclusiu `(sent_at, id)`, `count_unread`), `UserBlockRepository` (`block` i `unblock` idempotents, `is_blocked`) i `PushNotifier` (`notify(recipient_id, message)`).
- **Push:** `FcmPushNotifier` (`app/infrastructure/direct_chat/fcm_push_notifier.py`) implementa `PushNotifier.notify(recipient_id, message)` sobre `PushService` (TG-73; signatura intacta): títol el nom del remitent (`Perseida` si no es troba, via `SqlSenderNameLookup`, que llegeix `users.display_name`), cos el text truncat a 100 caràcters (99 més «…») i `data = {conversation_id}`. Mai propaga errors. `NoopPushNotifier` es conserva només com a doble de prova. Dispositius i enviament: [[#Dispositiu registrat per a push (implementat)]] i [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]].
- **Ports compartits (#402):** `SendRateLimiter` i `Verdict` viuen a `app/domain/shared` (abans a `domain/chat`) i el cursor opac a `app/application/shared/cursor.py`. `PUBSUB_UNAVAILABLE` és a `application/shared/error_codes.py`; el xat d'esdeveniment el reexporta. `MessageModerator` s'ha esborrat a la 4/8 de TG-81: el worker de la cua fa servir `ContentEvaluator` ([[#Worker de la cua (TG-81, tasca 4/8)]]).
- **Ports nous del servei:** `ChatUserDirectory.exists(user_id) -> bool` (només usuaris vius, `deleted_at` buit) i `DirectMessageBroadcaster.deliver(message, *, recipient_id, origin) -> int` (nombre de subscripcions al canal del destinatari en el moment de publicar; no confirma recepció; `ExternalServiceError` si el pub/sub cau).
- **`DirectChatService`** (`app/application/direct_chat/direct_chat_service.py`): comprova participant, bloqueig en tots dos sentits, text i idempotència; després aplica el límit i desa (el missatge queda `pending` i s'encua, TG-81). La clau `(sender_id, client_message_id)` és única; reutilitzar-la amb una altra conversa o text dona `DIRECT_IDEMPOTENCY_CONFLICT`.
- **Outbox:** el missatge i `direct_message_outbox` es confirmen en una mateixa transacció. L'ack confirma acceptació durable, no entrega. Un despachador prova les entrades pendents i les reintenta; l'entrega és com a mínim una vegada i el client deduplica per id. La decisió i el compromís respecte al criteri 14 de TG-65 són a [[0034-outbox-xat-directe]] (acceptada). El limitador Redis caigut rebutja abans del desat; un bloqueig completat abans del despatx evita publicar la sortida pendent, però conserva l'historial.
- **Persistència:** `direct_conversations` té parella única ordenada i marques de lectura; `direct_messages` té `UNIQUE(sender_id, client_message_id)` i índex d'històric `(conversation_id, sent_at DESC, id DESC)`; `user_blocks` desa els bloquejos direccionals. `direct_message_outbox` registra la sortida pendent del missatge.
- **Consultes i bloqueig (#404):** `ConversationSummary` (domini, immutable: `conversation`, `last_message` o `None`, `unread_count >= 0`) i els ports `DirectConversationRepository.summaries_of(user_id)` (una sola crida; ordre: `sent_at` del darrer missatge descendent, o `created_at` de la conversa si no en té, desempat per id descendent) i `UserBlockRepository.blocked_among(blocker_id, user_ids) -> set[UUID]` (una sola consulta).
  - `list_conversations(user_id) -> list[ConversationOverview]`: dues crides als ports sigui quin sigui el nombre de converses (cap N+1). Cada fila (`application/direct_chat/models.py`) porta `conversation_id`, `other_user_id`, `other_display_name`, `other_avatar_url`, `last_message_preview` (truncada a 100 caràcters: 99 més «…»), `last_message_at`, `last_message_sender_id`, `unread_count`, `blocked_by_me` (només per a qui bloqueja) i `created_at`.
  - `get_history(user_id, conversation_id, *, before=None, limit=50) -> DirectHistoryPage`: participant (si no, `CONVERSATION_NOT_FOUND`), `limit` d'1 a 50 i cursor opac (`encode_cursor`/`decode_cursor`, `VALIDATION_ERROR`; `before=""` és invàlid). Els elements van del més nou al més antic i `next_cursor` és `None` a l'últim. Bloquejar no amaga l'historial.
  - `mark_read_through(user_id, conversation_id, last_message_id)`: només participants; avança la marca fins al missatge carregat i no retrocedeix. El missatge ha de pertànyer a la conversa; l'historial buit no avança la marca. Els enviaments se serialitzen per conversa i reben un `sent_at` estrictament creixent en l'ordre d'inserció, fins i tot amb rellotges desfasats.
  - `block_user`/`unblock_user`: idempotents. Bloquejar-se a un mateix dona `CANNOT_MESSAGE_SELF`, bloquejar un usuari inexistent `USER_NOT_FOUND`; desbloquejar no comprova l'existència. Desbloquejar conserva l'historial.

## Estats de moderació del contingut (TG-81)

Domini (tasca 1/8), persistència (tasca 2/8), encuament (tasca 3/8), worker (tasca 4/8) i difusió i lectures (tasca 5/8): els repositoris desen i llegeixen aquests camps i encuen el contingut nou, el worker hi aplica el veredicte i només es difon i es mostra als altres l'aprovat; cap API exposa l'estat encara ([[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]).

- **`Verdict`** (`app/domain/shared/moderation.py`): `allow` o `flagged`. És el veredicte del port `ContentEvaluator` (TG-101); `app/domain/moderation/models.py` el reexporta. Si no hi ha veredicte, el port llança una excepció.
- **`ModerationStatus`**: `pending`, `approved`, `in_review` o `rejected` ([[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049]], TG-812). `after(verdict)` només canvia des de `pending`: `allow` dona `approved` i `flagged`, `in_review`. `reviewed(decision)` (`ReviewDecision`: `approve` / `reject`) només canvia des de `in_review`; la resta llança `ConflictError` (`MODERATION_REVIEW_CONFLICT`).
- **Missatges** (`ChatMessage`, també el de les sortides, i `DirectMessage`): `moderation_status`, `pending` per defecte, i `apply_verdict(verdict)`.
- **Publicacions** (`Post`): `moderation_status`, `version` (des d'1) i `pending_revision` (`PostRevision`: `text` i `status`, `pending`, `in_review` o `rejected`).
  - `text` és l'última versió aprovada, o l'única si no s'ha aprovat mai. Només una publicació `approved` pot tenir revisió.
  - `submit_edit(text)`: una publicació `rejected` no es pot editar (`409 POST_REJECTED`); si no s'ha aprovat mai, substitueix el text i torna a `pending`; si està aprovada, desa el text nou com a revisió (substituint l'anterior, també si era `rejected`); tornar al text aprovat la descarta. Cada canvi puja `version`; repetir l'últim text no fa res.
  - `resolve_review(version, decision, now)`: resol una publicació o revisió `in_review` en la versió actual; si no coincideix o no és `in_review`, llança `MODERATION_REVIEW_CONFLICT`.
  - **`moderation_review` (migració `c5e8a1f3d927`):** una fila per `(content_type, content_id, version)` que entra a revisió (`category` nul·lable, `flagged_at` explícit sense default, `decision`, `resolved_by` → `users`, `resolved_at`), sense FK al contingut.
  - `apply_verdict(version, verdict, *, now=None)`: ignora els veredictes d'una altra versió o de contingut ja resolt. Una revisió amb `allow` passa a `text` i `edited_at` pren `now` (el worker hi passa el seu rellotge; si no n'hi ha, l'hora actual); amb `flagged` queda `in_review`.
- Aquests camps estan exclosos de `model_dump` (`exclude=True`): la persistència els ha d'escriure explícitament.
- `hidden` / `hidden_at` (TG-740) és independent de l'estat de moderació.

### Persistència de l'estat i cua de moderació (TG-81, tasca 2/8)

Migració `a3f1c9d2b845` (ADR-0023: `VARCHAR` + `CHECK`, no `ENUM`).

- **`chat_messages`, `direct_messages` i `posts`:** `moderation_status` (`pending`, `approved` o `in_review`), `NOT NULL`, amb valor per defecte `pending` a la BD. Les files que ja existien van quedar `approved`.
- **`posts`:** a més, `version` (≥ 1, per defecte 1) i la revisió pendent en dues columnes, `pending_revision_text` (1 a 1000 caràcters) i `pending_revision_status` (`pending` o `in_review`). Els `CHECK` exigeixen que les dues siguin nul·les o no ho siguin alhora i que només existeixin si la publicació és `approved`.
- **`moderation_queue`:** una fila per `(content_type, content_id, version)` que espera ser moderada. `id` `bigint` d'identitat (l'ordre d'arribada), `attempts`, `next_attempt_at` i `created_at`. **Sense FK i sense text:** el text es llegeix de la taula del contingut quan es processa l'element; els orfes (contingut esborrat) els completa el worker sense reintentar ([[#Worker de la cua (TG-81, tasca 4/8)]]). `UNIQUE(content_type, content_id, version)`. Sense cap índex més: `claim_next` llegeix amb `ORDER BY id LIMIT 1` i la clau primària ja el serveix (un índex que comencés per `next_attempt_at` no tornaria les files en aquest ordre).
- **Repositoris:** com que els camps surten de `model_dump`, els repositoris de xat, missatges directes i publicacions els escriuen i llegeixen de manera explícita. La revisió d'una publicació només es llegeix si l'estat és `approved`. `update()` escriu estat, versió i revisió.
- **Port `ModerationQueue`** (`app/domain/moderation/ports.py`) amb `ContentKind` i `QueueItem` (`models.py`), i adaptador `SqlModerationQueue` (`app/infrastructure/moderation/queue_repository.py`); la taula (`ModerationQueueRow`) és a `app/infrastructure/persistence/moderation_queue.py`:
  - `enqueue`: idempotent (`ON CONFLICT DO NOTHING`).
  - `claim_next`: el més antic per `id` amb `next_attempt_at <= now()`. No canvia ni bloqueja res: pensat per a **un sol worker**.
  - `complete`: esborra la fila.
  - `fail`: suma un intent i ajorna fins a la data donada. Amb un ajornament, un element fallit deixa passar els següents.

### Encuament en la mateixa transacció (TG-81, tasca 3/8)

- **On:** dins dels repositoris, en la mateixa transacció que el contingut, com l'outbox del xat directe ([[0034-outbox-xat-directe]]). La sentència és `enqueue_statement` (`app/infrastructure/persistence/moderation_queue.py`, perquè els repositoris de contingut no importin la infraestructura de moderació), compartida amb `SqlModerationQueue.enqueue` i idempotent (`ON CONFLICT DO NOTHING`). Si falla l'encuament, el contingut tampoc es desa, i a l'inrevés. Per això ja no hi pot haver contingut `pending` sense fila a la cua i no cal cap reconciliació.
- **Publicacions:** `Post.awaiting_verdict` diu si cal un veredicte (`pending` o revisió `pending`). `create` i `update` encuen `('post', id, version)` només si `awaiting_verdict`. `PostService.update_post` fa servir `submit_edit()`; repetir l'últim text no escriu res. `Post.edit()` s'ha esborrat.
- **Publicacions de 24 h (TG-839):** `create` encua `('story', id, 1)`; la migració `fb3bfbf37a59` amplia el `CHECK` de `content_type` amb `story` (el *downgrade* esborra abans els elements `story` de la cua).
- **Missatges** (xat d'esdeveniment i de sortida, xat directe): `add_message` i `add` encuen `('chat_message' o 'direct_message', id, 1)` només si el missatge s'ha inserit; un reintent idempotent no torna a encuar. Al directe, missatge, outbox i cua van junts.
- **Sense moderació síncrona:** `ChatService` i `DirectChatService` ja no reben cap moderador; `ApproveAllModerator` i el codi `CHAT_MESSAGE_REJECTED` s'han esborrat del backend.

### Worker de la cua (TG-81, tasca 4/8)

Decisió: [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]].

- **`ModerationWorker`** (`app/application/moderation/worker.py`): un sol worker, un element cada vegada, per ordre d'arribada. Es llança com a tasca al `lifespan` (com el despatxador de l'outbox, [[0034-outbox-xat-directe]]) i es cancel·la en aturar l'aplicació. Si no hi ha res per fer, o falla prendre o ajornar l'element, espera 1 s (sondeig).
- **Ports** (`app/domain/moderation/ports.py`; el contracte «moderation does not import other features» no deixa fer servir els de posts ni xat):
  - `ContentEvaluator` (TG-101): `evaluate_text` i `evaluate_image`.
  - `ModeratedContent` (un adaptador per mòdul, compost per tipus a `app.main`: `SqlModeratedPosts` a `infrastructure/posts/moderated_content.py`, `SqlModeratedStories` a `infrastructure/stories/moderated_content.py` (TG-839), i el xat i el directe amb `SqlModeratedMessages` de `infrastructure/persistence/moderated_messages.py`; `ModeratedContentByKind` a `infrastructure/moderation/` tria per `item.kind` i no importa cap mòdul germà, ADR-0016): `load(item)` retorna un `ModerationTarget` (text i, si és una publicació, `image_path`; una publicació de 24 h només porta `image_path`, i el model exigeix almenys un dels dos) o `None` si el contingut s'ha esborrat, és d'una altra versió o ja està resolt; `apply(item, verdict, *, now)`; `outcome(item)` retorna l'autora i l'estat per a l'avís (TG-81, 6/8).
  - `StoredImages` (`LocalImageStore.read`): els bytes de la imatge o `None` si el fitxer no existeix. Una ruta que, resolta, queda fora de l'arrel de mèdia es tracta com a absent (també a `delete`).
- **Un element:** `load`; si torna `None`, `complete` (orfes i contingut ja resolt). Si no, primer el text, si n'hi ha (una publicació de 24 h no en té i només s'avalua la imatge, TG-839); si és `allow` i és la publicació (no una revisió) amb imatge, també la imatge (TG-96). `apply` sempre abans de `complete`: si el procés cau entremig, l'element torna a sortir i `load` ja no hi troba res pendent.
- **`apply` de les publicacions (`SqlModeratedPosts`):** publicacions amb `SELECT … FOR UPDATE`, `Post.apply_verdict` i `UPDATE … WHERE version = …` (les dues proteccions a propòsit; la segona repeteix el que garanteix el bloqueig). Missatges (`SqlModeratedMessages`) amb `UPDATE … WHERE moderation_status = 'pending'`. El mapatge fila ↔ `Post` és a `app/infrastructure/posts/mapping.py`, compartit amb `SqlPostRepository`.
- **Fail-closed** (amb la moderació encesa, mai s'aprova res sense veredicte):
  - Servei no disponible (`ExternalServiceError` de l'avaluador o de `StoredImages.read`): `fail` amb `retry_delay(attempts)` = 5 s × 2^intents, fins a 5 min; reintents il·limitats.
  - Qualsevol `ValidationError` de l'avaluador (`MODERATION_REJECTED_INPUT`) o fitxer d'imatge absent: `flagged` (revisió humana).
  - Error inesperat després de `claim_next` (també un `ExternalServiceError` de `load`, `apply` o `complete`): `fail` amb `retry_delay`. Quan `attempts + 1 >= UNEXPECTED_FAILURE_LIMIT` (10; `attempts` compta qualsevol intent fallit, també les caigudes del servei), `apply(flagged)` i `complete`: un element trencat no bloqueja la cua. Si aquest `apply` també falla, `fail` amb l'espera màxima i un error al log.
- **`MODERATION_ENABLED`** (`false` per defecte): apagat, el worker aprova el que hi ha a la cua sense cridar el servei (producció, fins que hi hagi la cua de revisió humana); encès, avalua i és fail-closed (la carrera de dues edicions concurrents està corregida: callout «Riscos coneguts» de [[#Difusió i lectures (TG-81, tasca 5/8)]]). Els ajustos (`ModerationSettings`, `PostsSettings`) es llegeixen al principi del `lifespan`, abans de crear res.
- **Logs sense contingut:** tipus de contingut, id, intents i tipus d'excepció o codi d'error; sense missatge ni traça (un `ValidationError` de pydantic porta el text). L'engine es crea amb `hide_parameters=True`.

### Difusió i lectures (TG-81, tasca 5/8)

- **Xat d'esdeveniment i de sortida:** `ChatService.send_message` ja no publica un missatge nou; el reintent idempotent el republica només si és aprovat, no ocult i fora del *cooldown*. Després d'un `apply` amb `allow` i abans de `complete`, el worker crida el port `ApprovedContentListener` (`app/domain/moderation/ports.py`). L'adaptador `ChatApprovalListener` (`app/infrastructure/chat/approval_listener.py`) passa els missatges del xat a `ApprovedMessagePublisher` (`app/application/chat/chat_service.py`), que llegeix el missatge amb `ChatRepository.find_approved` (aprovat, no ocult i sortida no ocultada) i en publica la trama de sempre amb `from: null`; l'autora també la rep i el client la deduplica per `id`. Directes i publicacions no fan res. És *best effort*: un error es registra sense contingut i l'element es completa igual. No marca la guarda de republicació.
- **Outbox del directe:** la selecció exclou els missatges `pending`, perquè no ocupin el lot ni el cursor. Només es lliura i es notifica l'`approved` no ocult; l'`in_review` es tanca com a lliurat sense lliurar ni push (com un ocult).
- **Lectures:** filtre SQL `moderation_status = 'approved' OR autor = lector` a `ChatRepository.page` (historial i obertura de sala), al darrer missatge de `list_rooms_of`, a `DirectMessageRepository.page`, al darrer missatge de `summaries_of` i a `PostRepository.list_by_event`. Els no llegits (`summaries_of` i `count_unread`) compten només l'aprovat. L'`OR` és un filtre sobre les files que ja llegeix l'índex `(sala, sent_at, id)`: no en canvia l'ús.
- **Denúncies:** `SqlReportableContent.find` exigeix `approved` als missatges i a les publicacions; les sortides no es moderen.

> [!warning] Limitació coneguda
> La imatge d'una publicació `pending` és accessible per `/media/` si se'n coneix la URL; ja no surt al llistat dels altres.

**Estat a l'API (6/8).** El `PATCH` d'una publicació aprovada respon amb el text aprovat i `moderation_status: approved`, i l'edició va a `pending_revision: {text, status}`, que només rep l'autora (per als altres, `null`). L'estat surt a tots els DTO, acks i trames, i el worker avisa l'autora de cada veredicte amb `moderation.status`. Detall a [[api#Estat de moderació a l'API (TG-81, tasca 6/8)]] i [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]].

> [!warning] Riscos coneguts
> - El `downgrade` de la migració seguit d'un `upgrade` deixa tot el contingut `approved` (també el que era `pending` o `in_review`) i sense revisions pendents. Només per a desenvolupament i *rollback* ([[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions]]).
> - `fail` rep la data del proper intent calculada per l'aplicació i `claim_next` compara amb `now()` de la BD: un desfasament de rellotge canviaria l'espera efectiva.
> - `SqlPostRepository.update` (edició de l'usuari) desa amb *compare-and-swap* sobre la versió llegida: `UPDATE … WHERE id AND updated_at <= :t AND version = :expected_version`, i si no escriu cap fila respon `STALE_WRITE` (409). **Corregit** (review de la 4/8, #268, i segona review): abans, dues edicions concurrents de l'autora llegien la versió *v* i desaven totes dues *v+1*, la cua (`ON CONFLICT DO NOTHING`) només en guardava la primera i el worker podia aplicar el veredicte del primer text al segon, no avaluat. Ara la segona edició d'una mateixa versió és rebutjada, i el client la veu com un 409 amb la publicació actual (un cas rar: dos dispositius de l'autora a la vegada). Un veredicte no canvia la versió: una edició llegida abans d'un veredicte pot trepitjar-lo, i això continua sent fail-closed (l'edició desa el que va calcular a partir del que havia llegit: un text o una revisió `pending`, que s'encua, o, si l'autora tornava al text aprovat, aquest text sense revisió i res a la cua; com a molt es perd una revisió ja aprovada, mai es mostra un text no avaluat). Test de regressió amb PostgreSQL a `tests/integration/moderation/test_moderated_content.py`.
> - Errors de BD intermitents (o que només fallin `load` o `apply`) durant uns 20 min (5 s + 10 s + … + 5 min, 9 esperes) fan arribar l'element al límit i envia l'element a revisió humana (mai s'aprova).
> - Un sol worker i un element cada vegada: en una ràfaga, la latència creix amb la cua. Amb la moderació apagada, el xat i els directes triguen fins a ~1 s més a arribar (sondeig del worker).
> - Un missatge aprovat tard conserva el seu `sent_at`: surt al mig de l'historial i, si qui el rep ja ha llegit un missatge posterior, no compta com a no llegit. Decisió de l'equip, confirmada a la review de la 5/8 (#269): l'ordre de la conversa és el d'enviament i el comptador de no llegits no es toca.
> - La difusió del worker és *best effort*: si Redis falla en aquell moment, o el procés cau entre `apply` i `complete`, el missatge no arriba en directe (queda a l'historial).
> - Un missatge directe `in_review` es tanca a l'outbox: si la revisió humana l'aprova més endavant, TG-812 ([[0049-revisio-humana-de-moderacio-i-estat-rebutjat]]) reobre l'entrada a l'outbox per lliurar-lo en directe i per push respectant bloquejos i `hidden_at`.
> - Si el worker s'atura hores, cada passada de l'outbox recorre totes les entrades pendents (O(pendents) per sondeig).

> [!todo] Pendent (TG-81)
> - Els comptadors de supervisió (staff) compten també el contingut pendent i en revisió.

## Dispositiu registrat per a push (implementat)

Mòdul `app/{domain,application,infrastructure}/devices/` (TG-73). Decisió a [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]].

| Entitat | Camps | Notes |
|---|---|---|
| `DeviceRegistration` | `id` (UUIDv7), `user_id`, `token`, `platform` (`android` o `ios`), `created_at`, `updated_at` | el `token` es neteja i ha de fer d'1 a 4096 caràcters; és **únic** a tota la taula |

- **Ports:** `DeviceRegistry` (`register`, un *upsert* atòmic per token: idempotent i, si el token era d'un altre usuari, el reassigna; `unregister(user_id, token)`; `tokens_of(user_id)`; `purge`) i `PushSender` (`send(tokens, PushNotification)` retorna un `PushResult` per token: `SENT`, `INVALID_TOKEN` o `TRANSIENT_ERROR`).
- **Serveis:** `DeviceService` (`register`, `unregister` i `unregister_quietly`, que el tancament de sessió fa servir i que no propaga errors) i `PushService.send_to_user`, que envia a tots els tokens de l'usuari, **purga** els `INVALID_TOKEN` i conserva els `TRANSIENT_ERROR`. Contracte per a les notificacions programades (#75): `PushSender.send` i `DeviceRegistry.tokens_of`.
- **Persistència:** taula `device_registrations` (migració `c4e8a1d7b392`): `id` `UUID` amb `uuidv7()`, `user_id` amb FK a `users` `ON DELETE CASCADE` i índex, `token` `UNIQUE`, `CHECK` sobre `platform` i `created_at`/`updated_at` `timestamptz` ([[0023-convencions-del-model-de-dades]]).
- **Esborrat de compte:** els dispositius cauen per `CASCADE` només amb l'esborrat real de la fila d'usuari.

## Denúncia de contingut (implementat)

Mòdul `app/{domain,application,infrastructure}/reports/` (TG-80). Una persona denuncia un missatge del xat d'esdeveniment, un missatge directe, una sortida o una publicació; un moderador o administrador revisa la cua des del panell. Revisar una denúncia (`reviewed`) oculta el contingut denunciat (TG-740); descartar-la (`dismissed`) només en canvia l'estat.

| Entitat | Camps | Notes |
|---|---|---|
| `ContentReport` | `id` (UUIDv7), `reporter_id`, `content_type`, `content_id`, `reason`, `details` (opcional), `content_excerpt`, `content_image_path` (opcional), `status`, `created_at` | immutable; `create()` la deixa `pending`; `resolve(status)` retorna una còpia; `hides_content` és cert si és `reviewed` (TG-740) |

- **Enums:** `ReportedContentType` (`chat_message`, `direct_message`, `outing`, `post`; no hi ha `event`: un esdeveniment no es denuncia; tampoc hi ha `image`: la imatge d'una publicació, de [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]], no té identificador propi i es denuncia amb la publicació, decisió de Raquel del 09/12/2026 a TG-741), `ReportReason` (`spam`, `harassment`, `offensive`, `other`) i `ReportStatus` (`pending`, `reviewed`, `dismissed`).
- **Regles:** `details` s'ometen si queden buits i fan com a màxim 500 caràcters (`REPORT_DETAILS_TOO_LONG`). No es pot denunciar el contingut propi (`CANNOT_REPORT_OWN_CONTENT`, 422) ni dues vegades el mateix (`ALREADY_REPORTED`, 409), tampoc després que la primera denúncia es resolgui o es descarti. És volgut (criteri 3 de TG-80, confirmat a la review de la PR #200): una mateixa persona no pot insistir amb un contingut que moderació ja ha descartat, però altres persones sí que el poden denunciar. Només es resol una denúncia pendent: `resolve(pending)` és invàlid (`INVALID_REPORT_RESOLUTION`) i una ja resolta dona `REPORT_ALREADY_RESOLVED` (409).
- **Excerpt:** `content_excerpt` és una còpia del text del contingut en el moment de denunciar, de fins a 500 caràcters (el tall el fa `create()`). No segueix les edicions ni els esborrats posteriors. Per a una sortida és el títol, més la descripció si n'hi ha. Privadesa: d'un missatge directe només es desa el missatge denunciat, no la conversa.
- **Imatge (TG-741):** `content_image_path` és la còpia de la ruta de la imatge d'una publicació (`posts.image_path`, columna `varchar(255)` nullable) en el moment de denunciar; als altres tipus és `null`. Una publicació no canvia d'imatge, però en esborrar-la el fitxer s'esborra i la ruta de la denúncia ja no serveix res.
- **Ports:** `ContentReportRepository` (`add`, `get`, `update`, `list_reports`) i `ReportableContent.find(content_type, content_id, reporter_id)`, que retorna `ReportedContent(author_id, excerpt)` o `None`. Un missatge directe d'una conversa on la denunciant no participa, o un missatge de xat d'una sala on no té accés (no està subscrita a l'esdeveniment ni participa a la sortida, la mateixa regla que el xat), dona el mateix `None` que un contingut inexistent: 404 `REPORTED_CONTENT_NOT_FOUND`, indistingible. L'accés es comprova en el moment de denunciar.
- **Servei:** `ReportService` (`create_report`, `list_reports`, `resolve_report`); la resolució queda al log amb l'id de la denúncia, l'estat nou i el moderador.
- **Persistència:** taula `content_reports` (migració `b7f4a2c9e815`): `id` amb `uuidv7()`, `reporter_id` amb FK a `users` `ON DELETE CASCADE`, `content_id` **sense FK** (apunta a quatre taules), `CHECK` sobre `content_type`, `reason` i `status`, `UNIQUE(reporter_id, content_type, content_id)` (cobreix la cursa de dues denúncies idèntiques) i índex `(status, created_at, id)` per a la cua ([[0023-convencions-del-model-de-dades]]). L'`UPDATE` de resoldre afegeix `AND status = 'pending'` perquè, de dues resolucions simultànies, es mantingui la primera.
- **Ocultar (TG-740):** `chat_messages`, `direct_messages`, `outings` i `posts` tenen `hidden_at` (nul·la; migració `c4d7e2a9f740`). Si `report.hides_content`, `ContentReportRepository.update` hi posa `now()` en la mateixa transacció que el compare-and-set, només si encara és visible: una resolució que perd la cursa no oculta res. Les lectures de sortides i publicacions filtren `hidden_at IS NULL`; `ChatMessage` i `DirectMessage` porten `hidden` i les respostes de l'API en buiden el text. `ReportableContent.find` tampoc no troba un contingut ja ocultat.
- **Cua:** de la denúncia més antiga a la més nova, amb cursor opac `(created_at, id)` i filtres per estat (per defecte `pending`) i tipus.

## Esdeveniment astronòmic (implementat)

Entitat `AstronomicalEvent` a `app/domain/events/models.py`; port `EventRepository` a `app/domain/events/ports.py`; taula `astronomical_events` a `app/infrastructure/events/tables.py` (migració `create_astronomical_events`) i repositori de lectura `SqlEventRepository`. La va crear TG-351 en lloc de TG-50 (acord entre Raquel i Manel, 09/11/2026). Forma pública: [[contracte-esdeveniments]].

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7, clau primària interna i estable |
| `source`, `external_id` | origen de l'esdeveniment; `UNIQUE (source, external_id)`. `source`: `launch_library_2`, `usno`, `skyfield`, `catalog` (fixats a [[0031-fonts-d-esdeveniments-sota-demanda|ADR-0031]]) |
| `title`, `summary` | text, en l'idioma de la font; no buit (ho comproven l'entitat i `EventResponse`) |
| `category` | `lunar`, `solar`, `meteor_shower`, `launch` |
| `starts_at`, `ends_at` | `timestamptz`; `CHECK ends_at >= starts_at` (a l'entitat, `EVENT_ENDS_BEFORE_START`). Índex a cadascuna |
| `latitude`, `longitude` | `double precision`, opcionals però totes dues o cap; índex GiST d'expressió `geography` (sense `geoalchemy2`) |
| `source_url` | opcional; només https (l'adaptador hi aplica `safe_https_url`) |
| `technical_data` | `jsonb` nul·lable (TG-55, migració `73b992c432d4`): les dades tècniques de la categoria tal com les dona la font, o `NULL`. Sense índex. A l'entitat és un `dict` i no un tipus fort (els value objects de `technical_data.py` importen `models.py`) |
| `created_at`, `updated_at` | `timestamptz`, `now()` per defecte |

Consultes del port, ordenades per `starts_at`:

- `list_between(start, end)`: els esdeveniments que se solapen amb `[start, end)`, és a dir, `starts_at < end` i `ends_at >= start`. Un esdeveniment instantani a `start` hi surt.
- `list_starting_between(start, end)`: els que compleixen `start <= starts_at < end`.
- `search(query)` (TG-51): els que se solapen amb `[query.start, query.end)`, de les `query.categories` (totes si és buit) i, amb `query.near`, només els que tenen ubicació dins del radi més tots els que no en tenen; ordenats per `starts_at` i `id`. És una sola sentència `UNION ALL` de dues branques disjuntes: la dels que tenen ubicació filtra amb `ST_DWithin` sobre l'expressió de l'índex GiST (`LOCATION_GEOGRAPHY`, compartida amb `tables.py`) i el seu predicat `latitude IS NOT NULL`, i l'altra agafa `latitude IS NULL`. Un `OR` hauria impedit fer servir l'índex.

Value objects del llistat (TG-51), immutables:

- `Proximity`: `location` i `radius_km` (1–20.000).
- `EventQuery`: `start`, `end`, `categories` i `near`. `EventQuery.from_filters` el construeix a partir dels filtres de `GET /api/events`: dies UTC amb `to` inclòs (`end` és les 00:00Z del dia següent), `from` per defecte avui i `to` 30 dies després de `from`, i 500 km de radi per defecte. Llança `ValidationError(VALIDATION_ERROR)` si `from` és posterior a `to`, si `to - from` passa de 90 dies o si la proximitat és incompleta (`lat` sense `lon` o al revés, o `radius_km` sense coordenades).

Escriptura i consulta per id (TG-50):

- `upsert_many(drafts)`: desa els `EventDraft` (l'esdeveniment tal com el dona una font, amb `source` i `external_id` i sense `id`). Si `(source, external_id)` ja hi és, n'actualitza les dades i `updated_at` (`now()`) i en conserva l'`id` i `created_at`. Si el lot repeteix una clau, es desa l'últim.
- `exists(event_id)`: si l'esdeveniment existeix (el fa servir TG-64 per a la sala de xat).
- `get(event_id)`: l'esdeveniment, o `None` si no existeix (TG-53, per saber si ha acabat abans de subscriure-s'hi).

Dades tècniques (TG-55, [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura|ADR-0043]]), a `app/domain/events/technical_data.py`. Una pluja de meteors i un llançament ja porten `technical_data` desat per la font; la Lluna i els eclipsis solars es calculen en llegir la fitxa i no es desen.

- `LaunchTechnicalData` (`rocket_name`, `rocket_family`, `provider`, `status`, `mission_type`, `orbit`, `pad_name`), `LunarTechnicalData` (`illumination_pct`, `distance_km`, `angular_diameter_arcmin`, `apsis`, `waxing`, `eclipse_type`, `umbral_magnitude`, `penumbral_magnitude`), `MeteorShowerTechnicalData` (`zhr`, `peak`, `period` com a `ActivityPeriod`, `radiant_constellation`, `radiant_ra`, `radiant_dec`, `entry_velocity_km_s`, `population_index`) i `SolarEclipseTechnicalData` (`eclipse_type` i `local`: `SolarEclipseLocal` amb `magnitude`, `obscuration` de 0 a 1, `duration` i `max_time`). Tots els camps són opcionals.
- Un valor fora del seu rang es descarta a `None` amb un avís (`_DiscardingData`); no llança mai. `EventDetails` (`event_id`, `category`, `technical_data`, `explanation`) valida que les dades siguin de la categoria de l'esdeveniment i, si no, llança `EventDetailsCategoryMismatchError` (un error nostre, 500).
- Ports nous (`ports.py`): `LunarCalculator`, `SolarEclipseLocalCircumstances` i `ExplanationCatalog`; el servei és `EventDetailsService` (`app/application/events/`).

Les fonts implementen el port `EventSource` (nom, TTL i `fetch()`); `EventService` les refresca sota demanda abans de cada consulta ([[0031-fonts-d-esdeveniments-sota-demanda]]).

> [!success] Proximitat resolta a TG-51
> L'índex GiST és parcial (`WHERE latitude IS NOT NULL`) i `search` fa servir la mateixa expressió, `ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography`, i el mateix predicat. Un test d'integració ho comprova amb `EXPLAIN` (`Index Cond`).

## Quiz diari (implementat)

Entitats `app/domain/quiz/models.py`; taules a `app/infrastructure/quiz/tables.py` (migracions `create_quiz` i `seed_quiz_questions`, TG-60). `DailyQuiz` és la taula `quiz_days`: la primera vegada que es demana un dia s'hi desa la primera pregunta que encara no ha sortit o, si ja han sortit totes, la que fa més temps que va sortir (`next_question`). El dia no canvia si el banc creix, i les preguntes noves surten abans de cap repetició ([[contracte-quiz]]).

| Taula | Camps |
|---|---|
| `quiz_questions` | `id` UUIDv7 fix (ve del fitxer del seed), `position` (única, ordre de rotació), `correct_option` 0-3, `source_url` |
| `quiz_question_translations` | PK `(question_id, language)`, `statement`, `options` (4 textos), `explanation`; FK a `quiz_questions` amb `CASCADE` |
| `quiz_days` (`DailyQuiz`) | PK `quiz_date`, `question_id` (FK, `RESTRICT`) |
| `quiz_answers` (`QuizResult`) | `id` UUIDv7, `user_id` (FK a `users`, `CASCADE`), `quiz_date`, `question_id` (FK, `RESTRICT`), `chosen_option`, `correct`, `answered_at`; única `(user_id, quiz_date)` |

`score` del diagrama és `correct` (cert o fals): hi ha una sola pregunta per dia.

Desfer la migració `seed_quiz_questions` només esborra les preguntes sense respostes ni dies; tornar-la a aplicar insereix la resta amb els mateixos `id`. `Language` és a `app/domain/shared/language.py` perquè el fan servir users i quiz.

## Ratxa diària (implementat)

Entitat `DailyStreak` a `app/domain/streaks/models.py`; port `StreakRepository` a `app/domain/streaks/ports.py`; cas d'ús `StreakService` a `app/application/streaks/streak_service.py`; taula `daily_streaks` a `app/infrastructure/streaks/tables.py` (migració `create_daily_streaks`), repositori `SqlStreakRepository` i router `app/infrastructure/streaks/router.py`. Convencions de la taula: [[0023-convencions-del-model-de-dades]]. Vinculada a `User` com a «registre d'activitat».

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7, clau primària interna |
| `user_id` | `uuid`, únic (una ratxa per usuari), FK a `users.id` amb `ON DELETE RESTRICT` |
| `current_count` | enter; `CHECK current_count >= 1` |
| `last_activity_date` | `date`: l'últim dia UTC amb activitat |

**El dia és el dia UTC**, igual per a tots els usuaris (decisió de l'equip, 11/11/2026). `StreakService` el calcula amb un rellotge injectat; l'app no envia cap zona horària. Una activitat a les 23:50 UTC i una a les 00:10 UTC del dia següent són dos dies consecutius.

Regles (a `DailyStreak`):

- **Registrar** (`register_activity`): sense ratxa prèvia, 1; si l'última activitat és d'ahir, +1; si ja és d'avui, no canvia res; si és anterior a ahir, torna a 1.
- **Consultar** (`count_on`): `current_count` si l'última activitat és d'avui o d'ahir; sinó 0. El càlcul es fa en el moment de la consulta: no hi ha cap procés programat ni cache, i la consulta no escriu mai.
- `SqlStreakRepository.register_activity(user_id, today)` llegeix i escriu en una sola transacció: bloqueja la fila amb `SELECT ... FOR UPDATE` i crida `today()` ja amb el pany agafat. Així dues peticions alhora no compten dos cops i, a mitjanit UTC, l'ordre en què agafen el pany no canvia el resultat (el rellotge només avança). Sense fila prèvia, l'`INSERT ... ON CONFLICT DO NOTHING` fa de guarda i qui perd la cursa bloqueja la fila de qui guanya.

Endpoints (privats, amb sessió; l'usuari s'obté de la sessió com a `GET /api/users/me`, amb els mateixos 401, 403 i 503):

| Ruta | Què fa | Resposta |
|---|---|---|
| `POST /api/streaks/me/activity` | Registra l'activitat d'avui; idempotent dins del dia | `200` `{"current_count": N}` |
| `GET /api/streaks/me` | Consulta la ratxa vigent | `200` `{"current_count": N}` (0 si no en té o s'ha trencat) |

> [!todo] Pendent
> - Les rutes i el format de resposta els ha decidit TG-56; la visualització a l'app (TG-57) els ha de consumir i, si cal canviar-los, acordar-ho amb qui la faci.
> - Mutation testing del domini (`app/domain/streaks/`) pendent de l'eina (US #359-#362).

## Sortida d'observació (implementat)

Entitat `Outing` a `app/domain/outings/models.py` (la ubicació és el `Location` compartit de `app/domain/shared/location.py`); ports `OutingRepository` i `EventLookup` a `app/domain/outings/ports.py` (la sortida no importa res de la funcionalitat d'esdeveniments: ho vigila un contracte d'import-linter); cas d'ús `OutingService` a `app/application/outings/outing_service.py`; taula `outings` a `app/infrastructure/outings/tables.py` (migració `create_outings`), repositori `SqlOutingRepository` i router `app/infrastructure/outings/router.py` (TG-629). Una sortida la crea una usuària per quedar amb altres persones a observar el cel. **No és un esdeveniment astronòmic**: té una taula a part i mai surt a `/api/events/*`, així que el contracte amb Spotwise ([[contracte-spotwise]]) no canvia.

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7, el genera el domini; per defecte `uuidv7()` al servidor (ADR-0023, [[0023-convencions-del-model-de-dades]]) |
| `author_id` | `uuid`, FK a `users.id` amb `ON DELETE RESTRICT` |
| `event_id` | `uuid` o null: l'esdeveniment astronòmic relacionat. FK a `astronomical_events.id` amb `ON DELETE SET NULL` |
| `title` | 1-120 caràcters, sense blancs als extrems ni caràcters de control |
| `description` | 0-2.000 caràcters; conserva salts de línia i tabuladors |
| `starts_at`, `ends_at` | `timestamptz`; `CHECK ends_at >= starts_at` |
| `latitude`, `longitude` | obligatòries; `CHECK` de rang −90..90 i −180..180 |
| `place_name`, `place_address` | `varchar(120)` i `varchar(200)`, o null: el local recomanat triat com a lloc (TG-661). O les dues són null o cap; `CHECK` perquè el nom no sigui buit. L'adreça pot ser buida. Al domini és el value object `OutingPlace` |
| `created_at`, `updated_at` | les posa el servei amb el rellotge injectat; per defecte `now()` al servidor. Amb last-write-wins, `updated_at` és `min(client_updated_at, ara)` (TG-66) |
| `client_id` | `uuid` o null: clau d'idempotència de la cua offline, `UNIQUE(author_id, client_id)` (TG-66) |

Regles:

- **Crear:** l'inici no pot ser abans d'ara (`OUTING_STARTS_IN_PAST`) i la fi no pot ser anterior a l'inici (`OUTING_ENDS_BEFORE_START`). Un text massa llarg és un error, mai es retalla.
- **Editar** (`Outing.update` amb `OutingChanges`): només canvien els camps enviats; `event_id: null` treu l'esdeveniment. La regla de l'inici futur només s'aplica si canvien `starts_at` o `ends_at`: es pot corregir el títol d'una sortida que ja ha començat (decisió de Raquel, 17/11/2026).
- **Local triat** (TG-661, decisió de Raquel, 24/11/2026): si el lloc és un local recomanat, la sortida en desa el nom i l'adreça (`place`) perquè el detall els mostri; les coordenades segueixen sent `location`. Canviar només `location` esborra el `place`, perquè el nom ja no coincidiria; `place: null` l'esborra explícitament. Un nom buit o massa llarg, o una adreça massa llarga, és `OUTING_PLACE_INVALID` (422). No es desa l'identificador de Spotwise: la sortida no queda lligada al servei.
- **Permisos** (`OutingService`): qualsevol sessió llegeix; només l'autora edita o esborra (`ForbiddenError` `OUTING_FORBIDDEN`, 403). Una sortida que no existeix és `NotFoundError` `OUTING_NOT_FOUND` (404).
- **Esdeveniment relacionat:** si se'n dona un que no existeix, `ValidationError` `OUTING_EVENT_NOT_FOUND` (422): és un camp del cos, no la URL (decisió de Raquel, 17/11/2026). La FK n'és la defensa en profunditat.
- **Autora a la resposta:** `OutingDetails` porta l'`OutingAuthor` (`id`, `display_name`, `avatar_url`) amb un join a `users`; mai el correu.

### Participants d'una sortida (TG-668)

Taula `outing_participants` (`outing_id`, `user_id`, `joined_at`; clau `(outing_id, user_id)`, FK a `outings` i `users` `ON DELETE CASCADE`), port `OutingParticipants` i adaptador `SqlOutingParticipantRepository`; la decisió és a [[0038-xat-per-sortida-sala-generalitzada-i-participants]].

- **L'autora és participant** des que es crea la sortida (`OutingService.create`) i no la pot deixar: `ConflictError` `OUTING_AUTHOR_CANNOT_LEAVE` (409); si no hi va, l'esborra.
- **Qualsevol sessió pot apuntar-s'hi i deixar-la** (`join` i `leave`, idempotents). `join` diu si és nova (201) o ja hi era (200); `leave` revoca la sala de xat als sockets oberts de la persona.
- **El xat de la sortida és per als participants:** la sala és una `ChatRoom` amb `outing_id` ([[chat#Xat de sortida (TG-668)]]).
- `OutingResponse.is_participant` diu si la sessió hi participa; les llistes ho resolen amb una sola consulta per pàgina.

> [!note] Diagrama UML
> El diagrama de la transcripció conserva `EventChatRoom` tal com surt de la incepció; al codi és `ChatRoom` (esdeveniment o sortida).

Endpoints a [[api#Sortides d'observació (TG-629)]].

## Publicacions d'esdeveniment (implementat)

Publicacions de la comunitat al feed general o vinculades opcionalment a un esdeveniment (`0..1`, TG-628 i TG-859), amb una imatge opcional des de TG-96 ([[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]]). Entitats `Post` (amb els value objects `PostAuthor`, `PostEventTag`, `PostRevision` i `PostLikeResult`) i `PostComment` a `app/domain/posts/models.py`; ports a `app/domain/posts/ports.py`; casos d'ús `PostService` i `PostInteractionService` a `app/application/posts/`; taules `posts`, `post_likes` i `post_comments` a `app/infrastructure/posts/tables.py` (migracions `create_posts` i `f8b4e2a1c9d3`), repositoris i router `app/infrastructure/posts/router.py`. Convencions de la taula: [[0023-convencions-del-model-de-dades]].

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7 (`uuidv7()`), clau primària |
| `event_id` | opcional (`0..1`, nul·lable des de TG-859, migració `f8b4e2a1c9d3`): FK a `astronomical_events.id` amb `ON DELETE CASCADE`. Al domini, `Post` porta `event_id` i `event: PostEventTag(id, title) \| None` (amb invariant `event.id == event_id`) |
| `user_id` | l'autora; FK a `users.id` amb `ON DELETE CASCADE`. Al domini és `author: PostAuthor(id, name)` |
| `text` | `varchar(1000)`, `CHECK length(text) BETWEEN 1 AND 1000` |
| `created_at`, `edited_at` | `timestamptz`; `edited_at` és `null` fins que es publica un text editat (TG-81, vegeu la nota de sota) |
| `updated_at` | `timestamptz` NOT NULL: l'última escriptura, per al last-write-wins (TG-66). En crear, és `created_at`; `Post.submit_edit(text, at=t)` hi posa `t` (TG-81: `edited_at` només es mou quan es publica el text editat). Per a les files que ja existien, la migració hi va posar `COALESCE(edited_at, created_at)` |
| `client_id` | `uuid` o null: clau d'idempotència, `UNIQUE(user_id, client_id)` (TG-66) |
| `image_path` | `varchar(255)`, nul·la: ruta de la imatge dins del volum de media (`posts/<uuid>.jpg` o `.png`; TG-96, migració `f1a96c3d2b40`). Al domini és `Post.image_path`; editar no la canvia |

Índexs de `posts`: `ix_posts_event_id_created_at_id` (`event_id`, `created_at DESC`, `id DESC`) per a la llista per esdeveniment i `ix_posts_created_at_id` (`created_at DESC`, `id DESC`) per al feed general (TG-859). Al domini, `Post` incorpora també els comptadors calculats en lectura `likes_count`, `liked_by_me` i `comments_count`.

### M'agrada i comentaris de les publicacions (TG-859)

Afegits a la migració `f8b4e2a1c9d3` dins el mòdul `posts`:

| Taula | Entitat / fila | Camps i restriccions |
|---|---|---|
| `post_likes` | `PostLikeRow` (resultat `PostLikeResult`) | PK composta `(post_id, user_id)`, FK a `posts.id` i `users.id` amb `ON DELETE CASCADE`, `created_at` (`timestamptz`, `now()` per defecte). Índex `ix_post_likes_user_id` sobre `user_id`. Operacions de m'agrada i retirar-lo idempotents |
| `post_comments` | `PostComment` / `PostCommentRow` | `id` UUIDv7 (`uuidv7()`), `post_id` (FK a `posts.id` `ON DELETE CASCADE`), `user_id` (FK a `users.id` `ON DELETE CASCADE`, indexat), `text` (`varchar(500)`, `CHECK length(text) BETWEEN 1 AND 500`), `created_at` (`timestamptz`, `now()` per defecte). Índex `ix_post_comments_post_id_created_at_id` (`post_id`, `created_at DESC`, `id DESC`) |

Regles de les interaccions (TG-859):

- **Text dels comentaris:** text pla netejat amb `clean_user_text` ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]), d'1 a 500 caràcters (`COMMENT_TEXT_EMPTY` / `COMMENT_TEXT_TOO_LONG`, 422); mai es trunca. Sense moderació asíncrona ni edició (decisió acordada a TG-859).
- **Visibilitat:** només es pot fer m'agrada, comentar o llistar/esborrar comentaris sobre publicacions `approved` i no ocultes; en cas contrari l'API respon `404 POST_NOT_FOUND`.
- **Autoria dels comentaris:** només l'autora pot esborrar el seu comentari (`COMMENT_FORBIDDEN`, 403); un comentari inexistent dona `COMMENT_NOT_FOUND` (404).

> [!warning] Risc en el `downgrade` de la migració `f8b4e2a1c9d3`
> Fer `alembic downgrade` de `f8b4e2a1c9d3` (per exemple en un rollback automàtic del CD, [[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions|ADR-0025]]) esborra les publicacions amb `event_id IS NULL` per poder restaurar la restricció `NOT NULL` sobre `posts.event_id`, i pot deixar òrfenes les seves imatges al volum `media_data`.

Regles de les publicacions:

- **Text:** el mateix netejat que els missatges de xat (vegeu [[#Xat d'esdeveniment (domini implementat)]]), amb la mateixa funció, `clean_user_text` d'`app/domain/shared/text.py`: sense caràcters de control ni invisibles perillosos i sense blancs als extrems. Buit dona `POST_TEXT_EMPTY` i de més de 1.000 caràcters `POST_TEXT_TOO_LONG` (422); mai es trunca. L'app el mostra sempre com a text pla, mai com a HTML ni com a enllaç ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]).
- **Autoria:** només l'autora pot editar o esborrar (`POST_FORBIDDEN`, 403); una publicació inexistent dona `POST_NOT_FOUND` (404). El servei comprova primer l'existència i després l'autoria. L'autora surt sempre de la sessió, mai del cos ni de la ruta.
- **Esdeveniment:** opcional al feed general (`POST /api/posts`); crear o llistar en un esdeveniment inexistent dona `EVENT_NOT_FOUND` (404), amb el port propi `EventLookup` (`app/domain/posts/ports.py`), que compleix `SqlEventRepository`; `posts` no importa la feature `events` (vegeu [[backend-hexagonal]]).
- **Nom de l'autora:** `display_name` del perfil, o `null` si no en té. El correu no surt mai: és una dada personal. L'app hi posa un nom genèric amb els 6 últims caràcters hexadecimals de l'`id` (`Usuari/a #3f9a2c`), que distingeix dues autores sense nom. Aquests caràcters són la part aleatòria del UUIDv7. L'`id` complet ja és públic a `author.id` i no dona cap permís (l'autoria es comprova amb la sessió), però porta la data de creació del compte (decisió de la persona responsable, 17/11/2026).
- **Imatge (TG-96):** opcional, JPEG, PNG o WebP de fins a 5 MB (`IMAGE_TOO_LARGE`, 413, amb la classe nova `PayloadTooLargeError`); `INVALID_IMAGE` (422) si no és una imatge sencera d'aquests formats. El port `PostImageStore` (`save` i `delete`) la desa recodificada sense metadades; l'adaptador és `LocalImageStore` (`app/infrastructure/images/`). `PostService.create_post` la desa després de validar l'esdeveniment i el text, i l'esborra si la publicació no es pot desar; `delete_post` esborra el fitxer amb la publicació i, si no pot, ho registra al log sense desfer l'esborrat (`MEDIA_UNAVAILABLE`, 503, només quan no es pot desar). Detall a [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044]].
- **Ordre i paginació:** de la més nova a la més antiga per `(created_at, id)`, amb cursor exclusiu (tant a les publicacions com als comentaris). El cursor públic és opac: `[created_at, id]` en JSON i base64url sense farciment, de 256 caràcters com a màxim. Un cursor mal format o no canònic dona `INVALID_CURSOR` (422). `limit` d'1 a 50, per defecte 20.

Endpoints complets i contracte a [[api#Publicacions d'esdeveniment (TG-628)]].

> [!note] Canvi del criteri 3 de TG-628 (08/12/2026, TG-81 tasca 3/8)
> El criteri deia que el `PATCH` «edita el text i desa `edited_at`». Amb la moderació, `edited_at` només es mou quan es publica un text editat. Una publicació mai aprovada canvia el text sense `edited_at`, perquè ningú més no n'havia vist l'anterior. Una d'aprovada el desa quan se n'aprova la revisió ([[#Estats de moderació del contingut (TG-81)]]). Per tant, l'etiqueta «editat» de l'app només surt quan els altres han vist un text anterior. Decisió de la persona responsable.

A l'app (`src/features/posts/`), el resum de l'esdeveniment mostra les fotos de les seves publicacions amb `EventPhotoCarousel` (vegeu [[frontend]], «Resum de l'esdeveniment (TG-950)»).

### Last-write-wins de sortides i publicacions (TG-66)

`effective_write_time(client_updated_at, now)` i `is_stale(write_time, stored)` són a `app/domain/shared/last_write_wins.py`, amb tests de propietats (hypothesis). L'error `StaleWriteError(code, *, current)` és a `app/domain/shared/errors.py` i és un `ConflictError` que porta l'estat actual. Els ports `PostRepository` i `OutingRepository` en fixen el contracte: `update`/`save` i `delete(id, *, at)` són condicionals a l'SQL. `find_by_client_id` i la creació amb `ON CONFLICT (autora, client_id) DO NOTHING` fan la creació idempotent. A les sortides, la regla «no començar en el passat» fa servir l'hora real del servidor, no `t`. Decisió: [[0011-client-offline-sqlite-last-write-wins#Concreció a TG-66 (04/12/2026)]]; endpoints a [[api#Escriptures sense connexió (TG-66)]].

## Publicacions de 24 h (implementat al backend)

Fotos efímeres sota un esdeveniment, sense text ni peu de foto, que caduquen 24 h després de publicar-se (TG-68). Entitat `EventStory` (amb el value object `StoryAuthor` i l'estat compartit `ModerationStatus` de `app/domain/shared/moderation.py`) a `app/domain/stories/models.py`; ports `StoryRepository`, `EventLookup`, `StoryImageStore` i `StoryCreateRateLimiter` a `app/domain/stories/ports.py`; cas d'ús `StoryService` a `app/application/stories/story_service.py`; taula `event_stories` a `app/infrastructure/stories/tables.py` (migració `d3d845ee2cb0`), repositori `SqlStoryRepository` i router `app/infrastructure/stories/router.py`. Convencions de la taula: [[0023-convencions-del-model-de-dades]].

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7 (`uuidv7()`), clau primària |
| `event_id` | FK a `astronomical_events.id` amb `ON DELETE CASCADE` |
| `user_id` | l'autora; FK a `users.id` amb `ON DELETE CASCADE`, indexada. Al domini és `author: StoryAuthor(id, name)` |
| `image_path` | `varchar(255)`: ruta dins del volum de media (`stories/<uuid>.jpg` o `.png`) |
| `created_at`, `expires_at` | `timestamptz`; `expires_at = created_at + 24 h` (`STORY_LIFETIME`) |
| `status` | `varchar` amb `CHECK` `pending`, `approved` o `in_review` |

Índex `ix_event_stories_event_id_expires_at` (`event_id`, `expires_at`) per a la llista d'un esdeveniment.

La purga (`expires_at <= now`, de tots els esdeveniments) no té esdeveniment, de manera que l'índex compost no li serveix: té `ix_event_stories_expires_at` (migració `a7c41e9b3d52`, afegida arran de la review de la PR #276) i carrega les caducades per lots amb paginació per clau (`id`, uuidv7).

Regles:

- **Rellotge injectat:** el domini no consulta mai l'hora; `EventStory.create(now=...)`, `is_expired(now)` i `is_visible_to(viewer_id, now)` reben l'instant, i `StoryService` rep el rellotge (`now: Callable[[], datetime]`).
- **Caducitat:** és caducada des de l'instant exacte `expires_at` (`now >= expires_at`). Una caducada no surt a cap resposta encara que la purga no s'hagi executat, i esborrar-la dona `STORY_NOT_FOUND` (404).
- **Visibilitat:** una caducada no la veu ningú; si no, una `approved` la veu tothom amb sessió i una `pending` o `in_review` només l'autora. La consulta ho filtra en una sola sentència (`expires_at > now` i (`approved` o de qui mira)), de la més nova a la més antiga. La llista no es pagina, tot i que [[qualitat]] ho demana per a les llistes: està acotada a un esdeveniment i a 24 h, amb un màxim de 10 publicacions per minut i per usuària (decisió de la persona responsable, 08/12/2026). Si cal, es paginarà en una US nova.
- **Moderació (TG-839):** tota publicació neix `pending` i `SqlStoryRepository.create` l'encua com a `('story', id, 1)` en la mateixa transacció ([[#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]); no s'edita mai, de manera que sempre és la versió 1. `EventStory.apply_verdict(verdict, *, now)`: `allow` → `approved`, `flagged` → `in_review`; només resol una `pending`, i una caducada a `now` ignora el veredicte. L'adaptador `SqlModeratedStories` (`app/infrastructure/stories/moderated_content.py`) dona al worker només la imatge (`ModerationTarget(image_path=...)`, sense text) i torna `None` si la publicació s'ha esborrat, ja està resolta o ha caducat (rellotge injectat), de manera que el worker completa l'element sense cridar el servei. `apply` llegeix la fila amb `FOR UPDATE`. L'antic `StoryStatus` provisional s'ha substituït per `ModerationStatus` (mateixos valors; a l'OpenAPI, l'esquema passa a dir-se `ModerationStatus`).

> [!warning] Risc acceptat: fotos aprovades sense avaluar a producció (review de la PR #299, 11/12/2026)
> Amb `MODERATION_ENABLED=false`, que és l'estat de producció fins que hi hagi la cua de revisió humana ([[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]), el worker aprova les publicacions de 24 h sense mirar-les i les veu tothom. Abans de TG-839 es quedaven `pending` i només les veia l'autora. Decisió de la persona responsable: es tracten igual que les publicacions amb imatge, que ja s'aproven així. El criteri 3 de TG-68 («res es veu sense avaluar») només es compleix del tot quan s'activi la moderació.
- **Imatge:** les mateixes regles que les publicacions (TG-96), compartides a `app/domain/shared/images.py` (5 MB, 2048 px, `INVALID_IMAGE`, `IMAGE_TOO_LARGE`). L'adaptador és el mateix `LocalImageStore` amb `folder="stories"`. Si la fila no es pot desar, la imatge s'esborra.
- **Esborrar:** només l'autora (`FORBIDDEN`, 403); primer el fitxer i després la fila, de manera que si el fitxer no es pot esborrar (`MEDIA_UNAVAILABLE`, 503) la publicació es conserva. No hi ha edició.
- **Límit de creació:** 10 per usuària cada 60 s (`STORIES_CREATE_RATE_LIMIT`, `STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS`), amb `RedisSendRateLimiter` (clau `ratelimit:stories:{user_id}`); si [[redis]] cau, deixa passar ([[0005-redis-nomes-com-a-cache-lazy]]).
- **Purga:** la tasca `stories-purge` del planificador (cada `STORIES_PURGE_INTERVAL_SECONDS`, 900 per defecte) esborra fitxer i fila de totes les caducades, de qualsevol estat. Les carrega per lots de 500 (`PURGE_BATCH_SIZE`) per no ocupar memòria sense límit, i el cursor per `id` passa de llarg de les que no es poden esborrar, de manera que no entren en un bucle. Si un fitxer no es pot esborrar, la fila es queda per a la propera execució. Al log només hi va el nombre d'esborrades ([[0022-logging-json-global-amb-stdlib|ADR-0022]]).
- **Fitxers orfes (review de la PR #276):** esborrar un esdeveniment o un compte elimina les files en cascada però no els fitxers. Després de les caducades, la mateixa tasca llista els fitxers de `stories/` més antics que `STORY_LIFETIME` + `ORPHAN_GRACE` (1 h) i esborra els que cap fila no referencia (`existing_image_paths`, en lots de 500). El marge evita esborrar la foto d'una pujada en curs, perquè el fitxer es desa abans que la fila. Un error en un fitxer no atura els altres ni la purga de files, i el log només porta el nombre d'orfes i el codi d'error, mai rutes (ADR-0022). Només cobreix `stories/`.
- **Aïllament:** `stories` no importa cap altra feature (contracte d'import-linter); l'existència de l'esdeveniment la demana amb el seu propi `EventLookup`.

Endpoints a [[api#Publicacions de 24 h (TG-68)]]. L'app és a [[frontend#Publicacions de 24 h (TG-68)]].

## Zona d'observació (implementat al backend)

Entitat a `app/domain/observation_zones/models.py`, port a `ports.py` i codis a `errors.py` (TG-70). Concreta `ObservationZone` del diagrama: `zoneId` és `id` (UUIDv7) i s'hi afegeix `name`; la ubicació és el `Location` compartit (`app/domain/shared/location.py`). `lightPollution` surt de `bortle_class` (TG-69); `cloudCoverage` ve de la previsió (`CloudForecast`, TG-69) i `recommendationScore` el calcula TG-71 ([[0037-fonts-de-meteorologia-i-contaminacio-luminica]]).

| Classe | Atributs |
|---|---|
| `ObservationZone` | `id: UUID`, `name: str` (no buit), `location: Location`, `bortle_class: int` (enter de 1 a 9); propietat `light_pollution: LightPollution` |
| `LightPollution` | `low` (Bortle 1–3), `medium` (4–5), `high` (6–9) |
| `CloudForecast` | `location: Location`, `hours: list[HourlyCloudCover]`; `cloud_cover_at(instant)` torna la nuvolositat de l'hora més propera, o `None` si cap hora és a menys de 30 min |
| `HourlyCloudCover` | `time: datetime` (amb zona), `cloud_cover: int` (0–100) |
| `ZoneProximity` | `location: Location`, `radius_km: float` (> 0 i finit, sense màxim) |
| `ZoneDistance` | `zone: ObservationZone`, `distance_km: float` |
| `RecommendedZone` | `zone: ObservationZone`, `distance_km: float`, `cloud_coverage: int` (0–100), `recommendation_score: int` (0–100); `RecommendedZone.of(found, cloud_coverage=, radius_km=)` en calcula la puntuació (TG-71) |

`ObservationZone.create(name, latitude, longitude, bortle_class)` i `ZoneProximity.create(latitude, longitude, radius_km)` validen i llancen `ValidationError` amb `OBSERVATION_ZONE_LATITUDE_INVALID` (fora de [-90, 90]), `OBSERVATION_ZONE_LONGITUDE_INVALID` (fora de [-180, 180]) o `OBSERVATION_ZONE_RADIUS_INVALID` (radi ≤ 0 o infinit); també rebutgen `NaN`.

Port `ObservationZoneRepository`: `save(zone)` i `find_within(near) -> list[ZoneDistance]`, de la més propera a la més llunyana (empat per `id`). L'implementa `SqlObservationZoneRepository` sobre la taula `observation_zones` ([[postgres#Taules]]). El consumeix `ZoneRecommendationService` (TG-71).

TG-69: una classe de Bortle que no és un enter de 1 a 9 (també `True`, `3.0` o `"3"`) dona `OBSERVATION_ZONE_BORTLE_INVALID`, tant amb `create` com construint l'entitat directament (el loader i el repositori). `check_observation_time(at, now=)` accepta des de l'inici de l'hora actual fins a ara + 15 dies, sense passar de les 23:30 UTC del dia 15 (l'última hora de la previsió), amb zona horària; si no, `OBSERVATION_TIME_OUT_OF_RANGE`. Port `CloudForecastSource.forecasts(locations) -> list[CloudForecast]`: una previsió per lloc, en el mateix ordre i amb una sola crida (vegeu [[serveis-externs#Meteorologia i contaminació lumínica (TG-69)]]).

TG-71: `recommendation_score(cloud_coverage, bortle_class, distance_km, radius_km)` és `round(0,50 · (100 − núvols) + 0,35 · (9 − Bortle) / 8 · 100 + 0,15 · (1 − distància / radi) · 100)`, arrodonida cap amunt a partir de 0,5 i limitada a 0..100; els pesos són les constants `CLEAR_SKY_WEIGHT`, `DARKNESS_WEIGHT` i `PROXIMITY_WEIGHT`. No puja si augmenten els núvols, el Bortle o la distància (tests de propietats amb hypothesis). `rank_zones` ordena per puntuació descendent, distància i `id` ([[contracte-zones-recomanades]]).

## Asteroides propers (implementat al backend)

Entitats a `app/domain/asteroids/models.py`, ports a `ports.py` i codi `ASTEROID_NOT_FOUND` a `errors.py` (TG-54, [[0039-fonts-d-asteroides-propers-cad-i-sentry]]). No són al diagrama de domini i no es desen: es llegeixen de JPL a cada consulta (amb cache).

| Classe | Atributs |
|---|---|
| `CloseApproach` | `designation: str` (no buit), `approach_at: datetime` (amb zona), `distance_au`, `distance_min_au`, `distance_max_au`, `velocity_km_s` (≥ 0), `absolute_magnitude: float \| None`; propietats `distance_km`, `distance_min_km`, `distance_max_km` (× 149.597.870,7) i `distance_lunar` (÷ 384.400 km) |
| `ImpactRisk` | `designation`, `impact_probability` (0–1), `palermo_cumulative`, `palermo_max`, `torino_max` (0–10), `potential_impacts` (≥ 0), `years: str`, `diameter_km: float \| None` |
| `AsteroidApproach` | `approach: CloseApproach`, `risk: ImpactRisk \| None` |
| `AsteroidDetail` | `designation`, `absolute_magnitude` (la de la primera aproximació, o `None`), `risk`, `approaches` per data |

`with_risks(approaches, risks)` dona a cada aproximació el risc del seu objecte (per `designation`) i les ordena per data i després per distància. Ports `CloseApproachSource` (`upcoming(days, max_distance_au)`, `of(designation, years, max_distance_au)`) i `ImpactRiskSource` (`risks()`), implementats per `JplClient`.

## Subscripció a un esdeveniment (implementat al backend)

Un usuari se subscriu a un esdeveniment per tenir-lo a «Els meus esdeveniments» i entrar a la seva sala de xat (TG-53). Viu dins la feature `events`, perquè necessita l'esdeveniment sencer (`ends_at`) i la seva forma pública (`EventResponse`); així no s'importa cap altra feature (vegeu [[backend-hexagonal]]). Entitat `EventSubscription` a `app/domain/events/models.py`; port `EventSubscriptionRepository` a `app/domain/events/ports.py`; codis a `app/domain/events/errors.py`; cas d'ús `SubscriptionService` a `app/application/events/subscription_service.py`; taula `event_subscriptions` a `app/infrastructure/events/tables.py` (migració `create_event_subscriptions`), repositori `SqlEventSubscriptionRepository` i router `app/infrastructure/events/subscriptions_router.py`. Convencions de la taula: [[0023-convencions-del-model-de-dades]].

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7 (`uuidv7()`), clau primària |
| `user_id` | FK a `users.id` amb `ON DELETE CASCADE` |
| `event_id` | FK a `astronomical_events.id` amb `ON DELETE CASCADE`; índex `ix_event_subscriptions_event_id` |
| `created_at` | `timestamptz`, `now()` per defecte |

`UNIQUE (user_id, event_id)` (`uq_event_subscriptions_user_id`), que també serveix per a les consultes per usuari.

Regles:

- **Acabat:** `AstronomicalEvent.has_ended(now)` és `ends_at < now`. Un esdeveniment en curs, o que acaba just ara, s'hi pot subscriure. `EventSubscription.create(user_id, event, now)` refusa un esdeveniment acabat amb `EVENT_ALREADY_ENDED` (409, `ConflictError`).
- **Ordre al servei** (`subscribe`): esdeveniment inexistent → `EVENT_NOT_FOUND` (404); ja subscrit → no canvia res (200), encara que l'esdeveniment hagi acabat; acabat → 409; si no, es crea (201). La idempotència va primer perquè un `PUT` repetit no canviï de resposta (decisió de la persona responsable, 17/11/2026).
- **Concurrència:** `INSERT ... ON CONFLICT (user_id, event_id) DO NOTHING RETURNING id`; dues peticions alhora deixen una sola fila i només una rep 201.
- **Baixa:** idempotent; no comprova que l'esdeveniment existeixi.
- **Les meves subscripcions:** tots els esdeveniments subscrits, també els acabats, ordenats per `starts_at` i després per `id`, sense paginar.
- **Xat (TG-64):** `SqlEventSubscriptionRepository.is_subscribed(user_id, event_id)` compleix per estructura el port `EventSubscriptions` de `app/domain/chat/ports.py`, que ja fa servir `ChatService`. La connexió del repositori amb el servei del xat és feina de TG-64.

Endpoints (privats, amb sessió; l'usuari surt de la sessió com a `GET /api/users/me`, amb els mateixos 401, 403 i 503):

| Ruta | Què fa | Resposta |
|---|---|---|
| `PUT /api/events/{event_id}/subscription` | Subscriu l'usuari de la sessió | `201` o `200`, sense cos; 404, 409, 422 |
| `DELETE /api/events/{event_id}/subscription` | Dona de baixa | `204`; 422 si l'identificador no és vàlid |
| `GET /api/me/subscriptions` | Esdeveniments subscrits | `200` `EventResponse[]` ([[contracte-esdeveniments]]) |

L'app els fa servir des de la pestanya Esdeveniments i el mapa: l'estrella de cada fila i de la fitxa de l'esdeveniment, i la pestanya «Els meus» (vegeu [[frontend#Subscripcions a esdeveniments (TG-53)]]).

## Preferències de notificació (implementat)

`NotificationPreference` (`app/domain/notifications/models.py`), una per usuari ([[0050-interruptors-per-tipus-d-avis-sense-proximitat]]).

| Camp | Notes |
|---|---|
| `categories` | `lunar`, `solar`, `meteor_shower`, `launch`, sense repetits; cap vol dir esdeveniments apagats |
| `lead_times` | `1h`, `1d`, `7d`, sense repetits; obligatòries si hi ha categories |
| `new_followers`, `photo_votes`, `daily_image`, `direct_messages` | interruptors, activats per defecte |

Taula `notification_preferences`; els interruptors són `boolean NOT NULL DEFAULT true` (migració `c2d8f4a7b910`). Port `NotificationPreferenceRepository`: `get`, `save` i `list_matching(category)`.

## Avisos socials i de la imatge del dia (implementat)

Decisió a [[0051-avisos-socials-i-de-la-imatge-del-dia]]. Els textos, en ca, es i en, són a `app/domain/notifications/notices.py`.

| Avís | Quan | Port i adaptador | Interruptor |
|---|---|---|---|
| Seguidor nou | `FollowService.follow` torna qui segueix només si el seguiment és nou | `FollowerNotifier` · `FcmFollowerNotifier` | `new_followers` |
| Vot a una foto | `PhotoVoteService.vote` torna l'autor de la foto només si el vot canvia | `PhotoVoteNotifier` · `FcmPhotoVoteNotifier` | `photo_votes` |
| Imatge del dia | `DailyImageNotificationService.run()`, des del planificador | `DailyImageSource`, `DailyImageAudience` i `DailyImageLog` (`infrastructure/notifications/daily_image.py`) | `daily_image` |

L'horari de la imatge del dia és una regla de domini (`daily_image_day`, `app/domain/notifications/daily_image.py`).

## Recordatoris d'esdeveniments i registre de lliuraments (implementat)

Avisos push abans que comenci un esdeveniment (TG-75). Regles al domini de `notifications` (`app/domain/notifications/reminders.py`), cas d'ús a `app/application/notifications/event_notification_service.py` i adaptadors a `app/infrastructure/notifications/` (`delivery_log.py`, `reminder_audience.py`). Decisió, destinataris i limitacions a [[0040-recordatoris-d-esdeveniments-amb-el-planificador]].

| Peça | Què és |
|---|---|
| `ReminderCandidate` | Usuari que pot rebre l'avís: `user_id`, `language`, `subscribed` i `preference` (`None` si mai n'ha desat cap) |
| `LeadTimeDecision` | Resultat de `select_lead_time`: `send` (l'antelació a enviar, si n'hi ha) i `skip` (les que es registren com a saltades) |
| `DeliveryStatus` | `sent`, `skipped` o `failed`; qualsevol compta com a tractat i mai es torna a enviar |
| `select_lead_time(starts_at, lead_times, now, recorded)` | Una antelació ha arribat des de `starts_at - delta` fins que l'esdeveniment comença; s'envia només la més propera arribada i no registrada, i les més llunyanes pendents es salten |
| `reminder_lead_times(candidate)` | Antelacions de la preferència, 1 dia sense preferència i **cap** si la preferència no té categories (apagat mana sobre la subscripció) |
| `build_reminder(event, lead_time, language)` | `PushNotification` en ca, es o en; `data = {type, event_id, category, lead_time}` i canal d'Android `event-reminders` |
| `ReminderAudience` (port) | `candidates_for(event)`: usuaris actius amb dispositiu i subscrits, amb preferència coincident (categoria) o sense preferència |
| `ReminderDeliveryLog` (port) | `recorded(event_id)`, `claim(user, event, lead_time, status)` (cert només per a qui insereix) i `mark_failed` |

`PushNotification` (TG-73) guanya el camp opcional `android_channel_id`; `FirebasePushSender` el posa a `AndroidConfig`.

**Taula `event_notification_deliveries`** (migració `e5a2c8f1b7d3`, sobre `c9a4e7d1b538`):

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7 (`uuidv7()`), clau primària |
| `user_id` | FK a `users.id` amb `ON DELETE CASCADE` |
| `event_id` | FK a `astronomical_events.id` amb `ON DELETE CASCADE`; índex `ix_event_notification_deliveries_event_id` |
| `lead_time` | `text`, `CHECK` `1h`, `1d` o `7d` |
| `status` | `text`, `CHECK` `sent`, `skipped` o `failed` |
| `created_at` | `timestamptz`, `now()` per defecte |

`UNIQUE (user_id, event_id, lead_time)` (`uq_event_notification_deliveries_user_id`) fa atòmic el `claim` (`INSERT ... ON CONFLICT DO NOTHING RETURNING id`) i serveix les consultes per usuari. L'expressió de coincidència de preferències (`preference_matches`, categoria) és compartida amb `list_matching` de TG-74.

## Perfil públic d'un usuari (implementat)

Decisió de TG-669 (`GET /api/users/{user_id}`, `UserService.get_public_profile`):

- **Visibilitat:** un usuari inexistent o esborrat (`deleted_at`) dona 404 `USER_NOT_FOUND`; un usuari suspès o banejat **es veu** (200), com qualsevol altre.
- **Camps exposats:** `id`, `display_name`, `avatar_url` i `created_at`, i des de TG-62 `followers_count`, `following_count` i `is_following`; mai correu, idioma ni rol.
- **Qui consulta:** cal sessió i el compte de qui fa la crida ha de ser utilitzable (403 `ACCOUNT_SUSPENDED` o `ACCOUNT_DELETED`, com a `/api/users/me`).
- `USER_NOT_FOUND` viu a `app/application/shared/error_codes.py`, compartit amb el xat directe i amb `users` (cap feature importa l'altra).

## Seguiments (implementat)

Decisions de TG-62 ([[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]]):

- **Taula `follows`:** `id` (UUIDv7), `follower_id`, `followed_id` i `created_at`. `UNIQUE (follower_id, followed_id)`, `CHECK (follower_id <> followed_id)`, FK amb `ON DELETE CASCADE` i dos índexs compostos per al cursor (keyset): `(followed_id, created_at DESC, id DESC)` per a la llista de seguidors i `(follower_id, created_at DESC, id DESC)` per a la de seguits (substitueixen l'antic `ix_follows_followed_id`).
- **Regles de domini** (`app/domain/follows`): `Follow.create` rebutja seguir-se un mateix (`CANNOT_FOLLOW_SELF`); `ensure_followable(is_deleted=, is_active=)` rep primitius, sense importar cap altra feature: rebutja comptes suspesos o bandejats (`USER_NOT_FOLLOWABLE`) i dona `USER_NOT_FOUND` per als esborrats. El servei obté l'estat del compte pel port `FollowAccounts`, i el contracte d'import-linter «follows no importa altres features» ho vigila. `FollowOutcome` és `CREATED`, `EXISTING` o `BLOCKED`.
- **Bloqueig:** seguir amb un bloqueig en qualsevol sentit dona `FOLLOW_BLOCKED`; `SqlUserBlockRepository.block` esborra els seguiments dels dos sentits en la mateixa transacció. Seguir serialitza la parella amb `lock_pair` (`infrastructure/persistence/locks.py`, compartit amb el xat directe).
- **Lectures:** els comptadors i les llistes (per cursor) deixen fora els comptes esborrats, suspesos i banejats. El perfil públic afegeix `followers_count`, `following_count` i `is_following` amb una sola `SELECT` (`profile_stats`) i una sola cerca de la sessió (`get_public_profile_for_viewer`). El repositori llança `ValueError` si `limit < 1` i tradueix una FK inexistent a `USER_NOT_FOUND`. Els ids de `/me/following/ids` es limiten a 5000.
- **Fites:** un seguiment nou registra `following` i `followers` amb el total acumulat.

## Minijoc amb reptes (implementat al backend)

Mòdul `minigame` (TG-97). Codi a `app/domain/minigame`.

- **`MinigameQuestion`:** tema (`constellation`, `planet` o `phenomenon`), quatre opcions diferents i l'opció correcta a la mateixa posició en els tres idiomes.
- **`Challenge`:** qui repta, qui és reptat (mai el mateix), la ronda de 10 preguntes diferents i la data; caduca 48 hores després si no l'han acabat tots dos. Té com a molt una `Play` per jugador.
- **`Play`:** inici (quan es dona la ronda), si és sense límit de temps i, en acabar, les respostes, la puntuació (encerts, de 0 a 10) i si ha arribat fora de temps.
- **Resultat:** quan han jugat tots dos; guanya la puntuació més alta i, si empaten, no hi ha guanyador.
- **Ronda (`pick_round`):** els temes es van alternant i l'ordre final es barreja. **Rècord (`beats_record`):** la primera partida el fixa; només una puntuació més alta el supera.

## Diagrama (transcripció)

```mermaid
classDiagram
    class Achievement {
        achievementId: ID
        name: String
        description: String
    }
    class UserAchievement {
        unlockedAt: DateTime
    }
    class DailyQuiz {
        quizDate: Date
        language: String
    }
    class QuizResult {
        resultId: ID
        score: Integer
        completedAt: DateTime
    }
    class DailyStreak {
        streakId: ID
        currentCount: Integer
        lastActivityDate: Date
    }
    class User {
        userId: ID
        preferredLanguage: String
        role: String
        accountStatus: String
    }
    class DeviceRegistration {
        deviceToken: String
    }
    class EventSubscription {
        subscriptionId: ID
        createdAt: DateTime
    }
    class AstronomicalEvent {
        eventId: ID
        type: String
        dateTime: DateTime
        latitude: Decimal
        longitude: Decimal
    }
    class ObservationZone {
        zoneId: ID
        latitude: Decimal
        longitude: Decimal
        cloudCoverage: Decimal
        lightPollution: Decimal
        recommendationScore: Decimal
    }
    class APOD {
        apodDate: Date
        title: String
        explanation: String
        mediaType: String
        mediaUrl: String
        copyright: String
    }
    class ContentReport {
        reportId: ID
        status: String
        createdAt: DateTime
    }
    class Notification {
        notificationId: ID
        notificationType: String
        scheduledAt: DateTime
    }
    class NotificationPreference {
        preferenceId: ID
        eventType: String
        dateCriteria: String
        proximityCriteria: String
    }
    class EventChatRoom {
        roomId: ID
    }
    class DirectConversation {
        conversationId: ID
    }
    class ChatMessage {
        messageId: ID
        text: String
        sentAt: DateTime
    }
    Achievement "1" --> "0..*" UserAchievement : fita
    User --> UserAchievement : fites desbloquejades
    DailyQuiz "1" --> "0..*" QuizResult : resultats
    User --> QuizResult : obté
    User --> DailyStreak : registre d'activitat
    User "1" --> "0..*" DeviceRegistration : dispositius
    User --> User : segueix
    User --> EventSubscription : subscripcions
    EventSubscription "0..*" --> "1" AstronomicalEvent : esdeveniment
    User "1" --> "0..*" ContentReport : crea denúncies
    User "1" --> "0..*" Notification : rep
    User "1" --> "0..*" NotificationPreference : preferències
    AstronomicalEvent "1" --> "0..1" EventChatRoom : sala de xat
    EventChatRoom "1" --> "0..*" ChatMessage : historial
    DirectConversation "1" --> "0..*" ChatMessage : historial
    User --> EventChatRoom : participa
    User --> ChatMessage : envia
    User "2" --> "0..*" DirectConversation : participants
```

## Fites (implementat)

Entitats `Achievement` i `UserAchievement` a `app/domain/achievements/models.py`; regles pures (`unlockable`, `progress`, `next_achievement`) a `rules.py`; port `AchievementRepository` a `ports.py`; cas d'ús `AchievementService` a `app/application/achievements/achievement_service.py`; taules `achievements` i `user_achievements` a `app/infrastructure/achievements/tables.py`, repositori `SqlAchievementRepository` i migració amb el catàleg inicial. Convencions de les taules: [[0023-convencions-del-model-de-dades]]. El catàleg de partida és a [[catalog-de-fites]].

`Achievement` (una fila del catàleg; s'amplia afegint files, sense tocar el motor):

| Camp | Notes |
|---|---|
| `id` | `uuid` UUIDv7 |
| `code` | text únic i no buit; identifica la fita en les dades |
| `name`, `description` | text |
| `kind` | tipus d'activitat que mesura (13 valors: `streak_days`, `quiz_completed`, `event_subscription`, `message_sent`...) |
| `threshold` | enter `>= 1`: el valor del `kind` que la desbloqueja |
| `category` | secció del catàleg: ratxes, quiz, esdeveniments, social o minijoc (independent del `kind`) |
| `position` | enter `>= 1`: ordre dins la categoria |

`UserAchievement` (una fita desbloquejada): `id`, `user_id` (FK a `users.id`, `ON DELETE RESTRICT`), `achievement_id` (FK a `achievements.id`, `ON DELETE RESTRICT`) i `unlocked_at` (`timestamptz`, sempre en UTC). El parell (`user_id`, `achievement_id`) és únic: un usuari no pot tenir dues vegades la mateixa fita.

Flux del motor (`AchievementService`):

- **Desbloquejar** (`record_activity(user_id, activity, value)`): `value` és el total de l'usuari per a aquella activitat (p. ex. 7 dies de ratxa). Desbloqueja les fites d'aquell `kind` amb `threshold <= value` que encara faltin. Una activitat desconeguda no falla ni desbloqueja res. Només retorna les desbloquejades en aquesta crida.
- **Només un cop:** `unlock` insereix amb `ON CONFLICT DO NOTHING` sobre el parell únic; dues peticions alhora no desbloquegen dues vegades i la que perd no ho informa.
- **Progrés** (`list_progress(user_id)`): per a cada fita, valor actual i meta. El valor actual mai passa de la meta i una fita desbloquejada surt sempre amb la barra plena. Per a les de ratxa és `StreakService.get_current_streak` (0 si ha caducat); les altres queden a 0 fins que la seva US hi connecti l'activitat. TG-930: abans de respondre, `list_progress` concedeix (idempotent) les fites bloquejades el valor actual de les quals ja arriba a la meta, perquè una fita assolida abans de la TG-862, o amb l'avís fallat, no quedi bloquejada a 1/1.

**Connexió amb la ratxa:** `StreakService.register_activity` avisa un port genèric, `ActivityLog` (`app/domain/shared/ports.py`), amb l'activitat `"streak_days"` i la ratxa actual. `AchievementService` implementa aquest port (`record`). El port viu a `domain/shared` i l'activitat és un text perquè les features no s'importin entre elles ([[backend-hexagonal]]). Si el motor falla, la ratxa ja registrada es manté i només es registra un avís. Quiz (TG-61) i subscripció (TG-53) hi connectaran la seva activitat de la mateixa manera, sense tocar el motor.

**Registre en consultar l'APOD:** `GET /api/apod` continua sent públic; la sessió hi és opcional (`get_optional_session`). Amb sessió vàlida, el router crida `ApodActivityService.register_visit` (`application/apod`), que fa de «best effort» a través del port `DailyActivityRegistrar` (`app/domain/apod/ports.py`); l'adaptador `UserStreakActivityRegistrar` (`infrastructure/apod`) resol l'usuari i avisa `StreakService.register_activity` (una vegada al dia, dia UTC), de manera que `apod` no importa `users` ni `streaks`. Això pot desbloquejar fites; sense sessió, amb token invàlid o caducat, no es registra res. Un error en registrar només queda al log i mai fa fallar la resposta de l'APOD. L'app només demana l'APOD d'avui, així que obrir l'app sense consultar-lo no compta com a activitat.

**Consulta (`GET /api/users/me/achievements`):** protegit amb sessió (401 `INVALID_SESSION` sense). Retorna una llista plana amb les fites del catàleg i el progrés de l'usuari de la sessió, i només el seu. Cada element porta `code`, `name`, `description`, `category`, `position`, `current` (progrés), `goal` (meta), `unlocked` i `unlocked_at` (UTC; `null` si no està desbloquejada). L'ordre és fix: les categories segueixen l'ordre de l'enum `AchievementCategory` (ratxes, quiz, esdeveniments, social, minijoc) i dins de cada una, `position`. Les dates surten del mètode `list_unlocked_at` del port `AchievementRepository` (`list_unlocked_ids` es manté per a `record_activity`).

**Totals de les activitats (TG-862):** el quiz, la subscripció a un esdeveniment i l'enviament d'un missatge (xat d'esdeveniment i directe) avisen un segon port genèric, `ActivityTracker.done(user_id, activity)` (`domain/shared/ports.py`), sense cap total. `AchievementService.done` llegeix els totals de l'usuari del port `ActivityTotals` (adaptador `SqlActivityTotals`: respostes i respostes encertades del quiz, subscripcions, missatges de text enviats i estadístiques del minijoc) i desbloqueja el que hi arribi. El progrés de `GET /api/users/me/achievements` també surt d'aquests totals, no només de la ratxa i dels seguidors. Un error de les fites no fa fallar l'acció: només queda un avís al log.

**Compartir i exportar (TG-862):** es compten un cop per subjecte a la taula `user_activities` (port `ActivityJournal`, adaptador `SqlActivityJournal`): `ActivityTracker.done` porta llavors el `subject_id`. L'app, després de compartir una fita desbloquejada, crida `POST /api/users/me/achievements/{code}/shares` (una fita desconeguda o bloquejada no compta), i després d'exportar un esdeveniment, `POST /api/events/{event_id}/calendar-exports` (404 si l'esdeveniment no existeix). L'exportació (`GET …/calendar.ics`) continua sent pública.

> [!todo] Pendent
> - L'avís en desbloquejar una fita queda per a una altra US.
> - La pantalla de fites i la compartició (TG-59) i l'avís en desbloquejar una fita queden per a altres US.

## Enllaços

- [[visio-general]], [[backend-hexagonal]], [[postgres]], [[chat]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]], [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]
- [[0004-arquitectura-hexagonal-i-tdd-al-domini]], [[0006-postgresql-postgis-font-de-veritat]]
- [[epiques-i-us]]
