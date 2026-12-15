# Catàleg de codis d'error

Convenció: `SCREAMING_SNAKE`, forma `<ENTITAT>_<MOTIU>` (p. ex. `EVENT_NOT_FOUND`). El `code` és contracte estable entre backend i frontend: no es reanomena. Els textos ca/es/en els aprova l'humà (preguntar). Només s'afegeixen files quan l'humà aprova cada codi.

## Codis transversals (TG-304)

Els genera el handler base, no un `DomainError`. Textos aprovats per la persona responsable (TG-304). El text de `RATE_LIMITED` el va revisar Oriol Orbea (22/11/2026, TG-469): és únic per a tots els seus orígens (també el del xat).

| Code | Status | Classe / origen | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `INTERNAL_ERROR` | 500 | Excepció inesperada | Sí | Alguna cosa ha anat malament. Torna-ho a provar. | Algo ha salido mal. Inténtalo de nuevo. | Something went wrong. Please try again. | infrastructure/api |
| `VALIDATION_ERROR` | 422 | `RequestValidationError` (amb `errors[]`) | Sí | Revisa les dades introduïdes. | Revisa los datos introducidos. | Please check the data you entered. | infrastructure/api |
| `NOT_FOUND` | 404 | Ruta inexistent | No | No s'ha trobat el que busques. | No se ha encontrado lo que buscas. | We couldn't find what you were looking for. | infrastructure/api |
| `METHOD_NOT_ALLOWED` | 405 | Mètode HTTP no permès | No | Aquesta acció no està permesa. | Esta acción no está permitida. | This action is not allowed. | infrastructure/api |
| `HTTP_<status>` | `<status>` | Altres errors HTTP de Starlette | Segons status | (missatge genèric) | (mensaje genérico) | (generic message) | infrastructure/api |
| `RATE_LIMITED` | 429 | Límit de peticions per IP del proxy (no passa per l'API; amb `Retry-After`) | Sí | Hi ha molta activitat ara mateix. Espera una mica i torna-ho a provar. | Hay mucha actividad ahora mismo. Espera un poco y vuelve a intentarlo. | There is a lot of activity right now. Please wait a moment and try again. | infra/nginx-proxy-manager/rate-limit.conf (TG-351, `/api/events/`). Text únic del client per a tots els orígens de `RATE_LIMITED` (també el del xat, TG-469): no descriu qui el provoca ni culpa la persona |

## Codis del client (TG-120)

Els genera el frontend, no el backend. Text en català aprovat per la persona responsable (TG-120); es i en afegits a TG-91 (`frontend/locales/`) i aprovats a la review de la PR #50.

| Code | Status | Classe / origen | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `NETWORK_ERROR` | — | `AppError` `kind: 'network'` (cap resposta del servidor) | Sí | No hi ha connexió. Comprova la xarxa i torna-ho a provar. | No hay conexión. Comprueba la red e inténtalo de nuevo. | No connection. Check your network and try again. | frontend `shared/errors/toAppError.ts` |
| `INVALID_RESPONSE` | 200 sense cos vàlid | `AppError` `kind: 'http'` (resposta il·legible) | No | Alguna cosa ha anat malament. No s'ha pogut carregar el contingut. | Algo ha salido mal. No se ha podido cargar el contenido. | Something went wrong. We couldn't load the content. | frontend `features/apod/api/getApodToday.ts` |
| `GOOGLE_SIGN_IN_EXPO_GO` | — | `AppError` `kind: 'http'` (client, `status: 0`) | No | L'inici de sessió amb Google no funciona a Expo Go. Usa l'app instal·lada (build de desenvolupament). | El inicio de sesión con Google no funciona en Expo Go. Usa la app instalada (build de desarrollo). | Google sign-in doesn't work in Expo Go. Use the installed app (development build). | frontend `features/auth/googleAuth.ts` (TG-342) |
| `GOOGLE_SIGN_IN_UNAVAILABLE` | — | `AppError` `kind: 'http'` (client, `status: 0`) | No | L'inici de sessió amb Google encara no està disponible. | El inicio de sesión con Google aún no está disponible. | Google sign-in isn't available yet. | frontend `features/auth/googleAuth.ts` (sense client id; TG-342) |
| `TOO_MANY_CONNECTIONS` | 429 | `AppError` `kind: 'http'` (client; el servidor tanca el WebSocket amb 4429, sense frame `error`) | No | Tens massa connexions obertes alhora (en altres dispositius o pestanyes). Tanca'n alguna i torna-ho a provar. | Tienes demasiadas conexiones abiertas a la vez (en otros dispositivos o pestañas). Cierra alguna y vuelve a intentarlo. | You have too many connections open at once (on other devices or tabs). Close one and try again. | client: tancament 4429 del WebSocket, `shared/realtime` (TG-64; límit `WS_MAX_CONNECTIONS_PER_USER`, ADR-0030) |
| `SEND_UNCERTAIN` | — | `AppError` `kind: 'network'` (client; l'últim intent d'enviament no va rebre resposta, o la connexió va acabar amb el missatge ja enviat) | Sí | No s'ha pogut confirmar l'enviament. Torna-ho a provar. | No se ha podido confirmar el envío. Vuelve a intentarlo. | We couldn't confirm the message was sent. Please try again. | client: cua de `send` de `shared/realtime` (TG-654; reintent amb el mateix `client_message_id`, ADR-0030) |
| `SHARE_FAILED` | — | `AppError` `kind: 'http'` (client, `status: 0`; el menú de compartir del sistema falla; tancar-lo no és error) | Sí | No s'ha pogut obrir el menú de compartir. Torna-ho a provar. | No se ha podido abrir el menú de compartir. Vuelve a intentarlo. | We couldn't open the share menu. Please try again. | frontend `features/achievements/share/shareAchievement.ts` (TG-59) |
| `REMINDER_EVENT_UNAVAILABLE` | — | Codi només del client (cap resposta de l'API; el mapa el passa a `MapStatus`) | No | Aquest esdeveniment ja no està disponible. | Este evento ya no está disponible. | This event is no longer available. | frontend `app/(app)/map.tsx` (TG-75, tasca #776; el recordatori porta un `eventId` que no és entre els esdeveniments carregats: el mapa només té els d'avui i dels 30 dies següents, així que pot existir però haver acabat; per això no és `EVENT_NOT_FOUND`) |

Missatges genèrics (TG-91, clau `errors.<CODE>` a `frontend/locales/`): els errors **recuperables** sense text propi fan servir `errors.INTERNAL_ERROR` (el text d'`INTERNAL_ERROR` de dalt). Els **no recuperables** sense text propi fan servir `errors.GENERIC_FINAL`: «Alguna cosa ha anat malament.» / «Algo ha salido mal.» / «Something went wrong.» (decidit per la persona responsable a TG-91; no convida a reintentar perquè no hi ha botó de reintent). `NOT_FOUND`, `APOD_UNAVAILABLE`, `INTERNAL_ERROR` i `GENERIC_FINAL` també tenen clau al frontend.

## Codis de l'APOD (TG-113, TG-115)

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `APOD_DATE_IN_FUTURE` | 422 | `ValidationError` | Sí | Aquesta data encara no ha arribat. Tria la d'avui o una d'anterior. | Esta fecha aún no ha llegado. Elige la de hoy o una anterior. | This date hasn't arrived yet. Choose today or an earlier date. | domain/apod |
| `APOD_DATE_BEFORE_START` | 422 | `ValidationError` | Sí | L'APOD només està disponible a partir del 16 de juny de 1995. | El APOD solo está disponible a partir del 16 de junio de 1995. | APOD is only available from June 16, 1995 onwards. | domain/apod |
| `APOD_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | Ara mateix no hem pogut carregar l'APOD. Torna-ho a provar d'aquí a una estona. | Ahora mismo no hemos podido cargar el APOD. Vuelve a intentarlo en un rato. | We couldn't load the APOD right now. Please try again in a while. | application/apod (constant `APOD_UNAVAILABLE`; l'adaptador de TG-46 la llança) |
| `APOD_TRANSLATION_UNAVAILABLE` | — (no arriba mai a la resposta) | `ExternalServiceError` | — | — | — | — | application/apod (constant; `LibreTranslateClient` la llança si el traductor no respon a temps, no s'hi pot connectar, respon un estat que no és 200 o un cos inservible. `ApodService` la captura i serveix l'APOD en anglès; TG-869, ADR-0052) |
| `DATABASE_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | El servei no està disponible ara mateix. Torna-ho a provar d'aquí a una estona. | El servicio no está disponible ahora mismo. Vuelve a intentarlo en un rato. | The service isn't available right now. Please try again in a while. | application/shared (`error_codes.py`; els repositoris la llancen si PostgreSQL no és accessible; TG-450) |
| `CHAT_ROOM_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta sala de xat ja no existeix. | Esta sala de chat ya no existe. | This chat room no longer exists. | application/chat (`add_message` amb una sala inexistent; TG-455) |
| `CHAT_MESSAGE_EMPTY` | 422 | `ValidationError` | Sí | El missatge no pot estar buit. | El mensaje no puede estar vacío. | The message can't be empty. | domain/chat (TG-453, TG-455) |
| `CHAT_MESSAGE_TOO_LONG` | 422 | `ValidationError` | Sí | El missatge és massa llarg (màxim 1000 caràcters). | El mensaje es demasiado largo (máximo 1000 caracteres). | The message is too long (1000 characters max). | application/chat (TG-453, TG-455) |
| `USER_EMAIL_EMPTY` | 422 | `ValidationError` | Sí | (pendent, preguntar) | (pendent) | (pendent) | domain/users |
| `USER_EMAIL_INVALID` | 422 | `ValidationError` | Sí | (pendent, preguntar) | (pendent) | (pendent) | domain/users (correu massa llarg o amb espais o caràcters de control) |
| `APOD_MEDIA_URL_INVALID` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/apod (l'URL del mitjà no és https) |
| `USER_GOOGLE_SUB_EMPTY` | 422 | `ValidationError` | Sí | (pendent, preguntar) | (pendent) | (pendent) | domain/users |
| `CANNOT_MESSAGE_SELF` | 422 | `BusinessRuleViolation` | Sí | No et pots enviar missatges a tu mateix. | No puedes enviarte mensajes a ti mismo. | You can't message yourself. | domain/direct_chat (conversa o bloqueig amb un mateix usuari; TG-400). Text aprovat per Oriol Orbea (22/11/2026, TG-65) |
| `CONVERSATION_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta conversa no existeix. | Esta conversación no existe. | This conversation doesn't exist. | domain/direct_chat (conversa inexistent o usuari que no n'és participant, perquè no se'n reveli l'existència; també un `last_message_id` desconegut o d'una altra conversa en marcar com a llegit; TG-400, TG-65). Text aprovat per Oriol Orbea (22/11/2026, TG-65) |
| `USER_NOT_FOUND` | 404 | `NotFoundError` | No | No hem trobat aquest usuari. | No hemos encontrado a este usuario. | We couldn't find this user. | application/direct_chat (obrir una conversa amb un usuari inexistent o esborrat; TG-65) i application/users (`GET /api/users/{user_id}` d'un usuari inexistent o esborrat; TG-669); el codi viu a `application/shared/error_codes.py`. Text aprovat per Oriol Orbea (22/11/2026) |
| `USER_BLOCKED` | 403 | `ForbiddenError` | No | Ara no pots enviar missatges en aquesta conversa. | Ahora no puedes enviar mensajes en esta conversación. | You can't send messages in this conversation right now. | application/direct_chat (algun dels dos usuaris bloqueja l'altre; el text no revela qui bloqueja; TG-65). Text aprovat per Oriol Orbea (22/11/2026) |
| `DIRECT_IDEMPOTENCY_CONFLICT` | 409 | `ConflictError` | No | Aquest missatge ja existeix amb un altre contingut. | Este mensaje ya existe con otro contenido. | This message already exists with different content. | application/direct_chat (`send_message` amb un `client_message_id` ja usat amb una altra conversa o un altre text; TG-65) |

Textos de `CANNOT_MESSAGE_SELF`, `CONVERSATION_NOT_FOUND`, `USER_NOT_FOUND`, `USER_BLOCKED` i `DIRECT_IDEMPOTENCY_CONFLICT` (xat directe, TG-65) aprovats per Oriol Orbea (26/11/2026).

## Codis dels esdeveniments (TG-351)

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `EVENT_ENDS_BEFORE_START` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/events (`ends_at` anterior a `starts_at`) |
| `EVENT_SOURCE_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | (no arriba al client) | (no arriba al client) | (no arriba al client) | infrastructure/events (TG-50; una font d'esdeveniments ha fallat: `EventService` l'absorbeix, ho registra i serveix el que hi ha a PostgreSQL, ADR-0031) |

## Codis de les sortides d'observació (TG-629)

Textos aprovats per Raquel (17/11/2026). Textos de `RATE_LIMITED`, `CHAT_INVALID_CURSOR` i `CHAT_INVALID_LIMIT` revisats per Oriol Orbea (22/11/2026), TG-469; `NOT_SUBSCRIBED` passa a no recuperable (un 409 no es reintenta al client) amb l'aprovació d'Oriol Orbea (22/11/2026), TG-469.

| Code | Status | Classe / origen | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `OUTING_TITLE_EMPTY` | 422 | `ValidationError` | Sí | Posa un títol a la sortida. | Ponle un título a la salida. | Give the outing a title. | domain/outings (títol buit o només blancs) |
| `OUTING_TITLE_TOO_LONG` | 422 | `ValidationError` | Sí | El títol pot tenir com a màxim 120 caràcters. | El título puede tener como máximo 120 caracteres. | The title can be at most 120 characters. | domain/outings (més de 120 caràcters un cop netejat) |
| `OUTING_DESCRIPTION_TOO_LONG` | 422 | `ValidationError` | Sí | La descripció pot tenir com a màxim 2.000 caràcters. | La descripción puede tener como máximo 2.000 caracteres. | The description can be at most 2,000 characters. | domain/outings (més de 2.000 caràcters un cop netejada) |
| `OUTING_PLACE_INVALID` | 422 | `ValidationError` | Sí | El local triat no és vàlid: cal un nom d'1 a 120 caràcters i una adreça de com a màxim 200. | El local elegido no es válido: hace falta un nombre de 1 a 120 caracteres y una dirección de 200 como máximo. | The chosen place is not valid: it needs a name of 1 to 120 characters and an address of at most 200. | domain/outings (nom buit o massa llarg, o adreça massa llarga, un cop netejats) |
| `OUTING_ENDS_BEFORE_START` | 422 | `ValidationError` | Sí | La sortida no pot acabar abans de començar. | La salida no puede terminar antes de empezar. | The outing can't end before it starts. | domain/outings (`ends_at` anterior a `starts_at`) |
| `OUTING_STARTS_IN_PAST` | 422 | `ValidationError` | Sí | La sortida no pot començar en el passat. | La salida no puede empezar en el pasado. | The outing can't start in the past. | domain/outings (en crear, o en editar si canvien les dates) |
| `OUTING_EVENT_NOT_FOUND` | 422 | `ValidationError` | Sí | Aquest esdeveniment ja no existeix. | Este evento ya no existe. | This event no longer exists. | domain/outings (`event_id` del cos que no existeix; application/outings) |
| `OBSERVATION_ZONE_LATITUDE_INVALID` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/observation_zones (latitud fora de [-90, 90] o NaN; TG-70, encara sense endpoint) |
| `OBSERVATION_ZONE_LONGITUDE_INVALID` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/observation_zones (longitud fora de [-180, 180] o NaN; TG-70, encara sense endpoint) |
| `OBSERVATION_ZONE_RADIUS_INVALID` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/observation_zones (radi ≤ 0 km o NaN; TG-70, encara sense endpoint) |
| `OBSERVATION_ZONE_BORTLE_INVALID` | 422 | `ValidationError` | No | (no arriba al client) | (no arriba al client) | (no arriba al client) | domain/observation_zones (classe de Bortle que no és un enter de 1 a 9; la rebutja el loader de `zones.json`, TG-69) |
| `OBSERVATION_TIME_OUT_OF_RANGE` | 422 | `ValidationError` | No | (pendent, TG-71) | (pendent, TG-71) | (pendent, TG-71) | domain/observation_zones (`check_observation_time`: instant anterior a l'hora actual, posterior a ara + 15 dies o a les 23:30 UTC del dia 15, o sense zona horària; TG-69, l'exposa TG-71) |
| `OUTING_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta sortida no existeix o s'ha esborrat. | Esta salida no existe o se ha borrado. | This outing doesn't exist or was deleted. | domain/outings (application/outings; també les sortides de `PUT /api/outings/{id}/participation` i `DELETE`, i el xat d'una sortida, REST i frame `error` de sala amb estat 404; TG-668) |
| `OUTING_FORBIDDEN` | 403 | `ForbiddenError` | No | Només qui ha creat la sortida la pot canviar. | Solo quien ha creado la salida puede cambiarla. | Only the person who created the outing can change it. | domain/outings (PATCH o DELETE d'una altra persona; application/outings) |
| `OUTING_AUTHOR_CANNOT_LEAVE` | 409 | `ConflictError` | No | Qui organitza la sortida no la pot deixar. Si no hi vas, esborra-la. | Quien organiza la salida no puede dejarla. Si no vas, bórrala. | The organiser cannot leave the outing. If you are not going, delete it. | domain/outings (`DELETE /api/outings/{id}/participation` de l'autora; application/outings; TG-668). Textos a `frontend/locales/` |

## Codis de les ràtxes (TG-56)

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `STREAK_COUNT_INVALID` | 422 | `ValidationError` | No | (no arriba al client) | (no arriba al client) | (no arriba al client) | domain/streaks (invariant intern: `current_count` < 1; el servei el calcula i l'API no el rep del client, així que no es pot provocar des de fora) |

## Codis de Redis pub/sub i WebSocket (TG-87, TG-63)

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `PUBSUB_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | El xat no està disponible ara mateix. Torna-ho a provar. | El chat no está disponible ahora mismo. Inténtalo de nuevo. | Chat is unavailable right now. Please try again. | infrastructure/cache |
| `UNKNOWN_FRAME_TYPE` | 422 | frame `error` del WebSocket | Sí | No entenem aquest missatge. | No entendemos este mensaje. | We don't understand this message. | application/realtime (TG-63) |
| `NOT_SUBSCRIBED` | 409 | frame `error` del WebSocket | No | Primer t'has d'unir a la sala. | Primero debes unirte a la sala. | You need to join the room first. | application/realtime (TG-63) |
| `FORBIDDEN` | 403 | frame `error` del WebSocket | No | No tens permís per fer això. | No tienes permiso para hacer esto. | You don't have permission to do that. | application/realtime (TG-63; l'emeten #64 i #65) i application/stories (TG-68, REST: esborrar la publicació de 24 h d'una altra persona; `ForbiddenError`) |
| `RATE_LIMITED` | 429 | `RateLimitedError` (REST) i frame `error` del WebSocket | Sí | Hi ha molta activitat ara mateix. Espera una mica i torna-ho a provar. | Hay mucha actividad ahora mismo. Espera un poco y vuelve a intentarlo. | There is a lot of activity right now. Please wait a moment and try again. | application/realtime (TG-63; límit de sales) i application/chat (TG-442; límit d'enviament per REST) |
| `CHAT_INVALID_CURSOR` | 422 | `ValidationError` | No | No s'ha pogut carregar l'historial. Torna a obrir la sala. | No se ha podido cargar el historial. Vuelve a abrir la sala. | We couldn't load the history. Please reopen the room. | application/chat (TG-442) |
| `CHAT_INVALID_LIMIT` | 422 | `ValidationError` | No | No s'ha pogut carregar l'historial. Torna a obrir la sala. | No se ha podido cargar el historial. Vuelve a abrir la sala. | We couldn't load the history. Please reopen the room. | application/chat (TG-442) |
| `CHAT_IDEMPOTENCY_CONFLICT` | 409 | `ConflictError` (frame `error` del WebSocket) | No | Aquest missatge ja existeix amb un altre contingut. | Este mensaje ya existe con otro contenido. | This message already exists with different content. | application/chat (`send_message` amb un `client_message_id` ja usat amb un altre text; TG-654) |

## Codis d'autenticació (TG-44)

Textos aprovats per la persona responsable (TG-44). Un compte banejat respon `ACCOUNT_SUSPENDED`. Claus i18n del frontend pendents (xat i inici de sessió).

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `INVALID_GOOGLE_TOKEN` | 401 | `UnauthorizedError` | Sí | No hem pogut verificar el teu compte de Google. Torna a iniciar sessió. | No hemos podido verificar tu cuenta de Google. Vuelve a iniciar sesión. | We couldn't verify your Google account. Please sign in again. | application/auth |
| `INVALID_SESSION` | 401 | `UnauthorizedError` | No | La teva sessió ha caducat. Torna a iniciar sessió. | Tu sesión ha caducado. Vuelve a iniciar sesión. | Your session has expired. Please sign in again. | application/auth |
| `ACCOUNT_SUSPENDED` | 403 | `ForbiddenError` | No | El teu compte està suspès. | Tu cuenta está suspendida. | Your account is suspended. | application/auth |
| `ACCOUNT_DELETED` | 403 | `ForbiddenError` | No | Aquest compte s'ha eliminat. | Esta cuenta ha sido eliminada. | This account has been deleted. | application/auth |
| `INSUFFICIENT_ROLE` | 403 | `ForbiddenError` | No | No tens permís per fer aquesta acció. | No tienes permiso para hacer esto. | You don't have permission to do this. | infrastructure/users (`require_role`, TG-77) |
| `PUSH_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | No es poden enviar les notificacions ara mateix. Torna-ho a provar d'aquí a una estona. | No se pueden enviar las notificaciones ahora mismo. Vuelve a intentarlo en un rato. | Notifications can't be sent right now. Please try again in a while. | infrastructure/push (`FirebasePushSender`: FCM caigut, timeout o quota; l'endpoint de prova d'admin; TG-73) |
| `IDENTITY_PROVIDER_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | Google no està disponible ara mateix. Torna-ho a provar d'aquí a una estona. | Google no está disponible ahora mismo. Vuelve a intentarlo en un rato. | Google is unavailable right now. Please try again in a while. | application/auth |
| `SESSION_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | No podem comprovar la teva sessió ara mateix. Torna-ho a provar d'aquí a una estona. | No podemos comprobar tu sesión ahora mismo. Vuelve a intentarlo en un rato. | We can't check your session right now. Please try again in a while. | infrastructure/auth (Redis no disponible) |
| `EMAIL_ALREADY_REGISTERED` | 409 | `ConflictError` | No | Aquest correu ja està associat a un altre compte. | Este correo ya está asociado a otra cuenta. | This email is already linked to another account. | infrastructure/users |

## Codis del quiz diari (TG-60)

Textos aprovats per la persona responsable (TG-60, 09/11/2026). Contracte a `obsidian_vault/arquitectura/contracte-quiz.md`.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `QUIZ_ALREADY_ANSWERED` | 409 | `ConflictError` | No | Ja has respost la pregunta d'avui. Torna demà per a una de nova! | Ya has respondido la pregunta de hoy. ¡Vuelve mañana para una nueva! | You've already answered today's question. Come back tomorrow for a new one! | domain/quiz |
| `QUIZ_EXPIRED` | 409 | `ConflictError` | Sí | Aquesta pregunta ja ha caducat. Carrega la d'avui. | Esta pregunta ya ha caducado. Carga la de hoy. | This question has expired. Load today's question. | domain/quiz |
| `QUIZ_QUESTION_MISMATCH` | 422 | `ValidationError` | Sí | Aquesta no és la pregunta d'avui. Torna-ho a provar. | Esta no es la pregunta de hoy. Inténtalo de nuevo. | This isn't today's question. Please try again. | domain/quiz |

## Codis de les publicacions d'esdeveniment (TG-628)

Textos presentats a la persona responsable a la tasca #634 (17/11/2026). `EVENT_NOT_FOUND` i `INVALID_CURSOR` tenen clau i18n des d'aquesta US. Els de la imatge (`INVALID_IMAGE`, `IMAGE_TOO_LARGE` i `MEDIA_UNAVAILABLE`, TG-96) són una proposta pendent d'aprovació. `PayloadTooLargeError` (413) és una classe nova de la capa d'aplicació.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `EVENT_NOT_FOUND` | 404 | `NotFoundError` | No | Aquest esdeveniment ja no existeix. | Este evento ya no existe. | This event no longer exists. | application/posts |
| `POST_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta publicació ja no existeix. | Esta publicación ya no existe. | This post no longer exists. | application/posts |
| `POST_FORBIDDEN` | 403 | `ForbiddenError` | No | Només qui ha escrit aquesta publicació la pot editar o esborrar. | Solo quien ha escrito esta publicación puede editarla o borrarla. | Only the person who wrote this post can edit or delete it. | application/posts |
| `POST_TEXT_EMPTY` | 422 | `ValidationError` | No | Escriu alguna cosa abans de publicar. | Escribe algo antes de publicar. | Write something before posting. | domain/posts |
| `POST_TEXT_TOO_LONG` | 422 | `ValidationError` | No | El text pot tenir com a màxim 1.000 caràcters. | El texto puede tener como máximo 1.000 caracteres. | The text can be at most 1,000 characters long. | domain/posts |
| `POST_REJECTED` | 409 | `ConflictError` | No | Aquesta publicació s'ha rebutjat i no es pot editar; només la pots esborrar. | Esta publicación se ha rechazado y no se puede editar; solo puedes borrarla. | This post was rejected and can't be edited; you can only delete it. | domain/posts (`Post.submit_edit` d'una publicació rebutjada per una persona, abans de validar el text; TG-812) |
| `COMMENT_NOT_FOUND` | 404 | `NotFoundError` | No | Aquest comentari ja no existeix. | Este comentario ya no existe. | This comment no longer exists. | application/posts (TG-859) |
| `COMMENT_FORBIDDEN` | 403 | `ForbiddenError` | No | Només qui ha escrit aquest comentari el pot esborrar. | Solo quien ha escrito este comentario puede borrarlo. | Only the person who wrote this comment can delete it. | application/posts (TG-859) |
| `COMMENT_TEXT_EMPTY` | 422 | `ValidationError` | No | Escriu alguna cosa abans de comentar. | Escribe algo antes de comentar. | Write something before commenting. | domain/posts (TG-859) |
| `COMMENT_TEXT_TOO_LONG` | 422 | `ValidationError` | No | El comentari pot tenir com a màxim 500 caràcters. | El comentario puede tener como máximo 500 caracteres. | The comment can be at most 500 characters long. | domain/posts (TG-859) |
| `INVALID_CURSOR` | 422 | `ValidationError` | No | No s'han pogut carregar més resultats. Torna-ho a provar. | No se han podido cargar más resultados. Vuelve a intentarlo. | More results could not be loaded. Try again. | application/posts, application/outings (TG-644) |
| `INVALID_IMAGE` | 422 | `ValidationError` | No | La imatge no és vàlida. Tria una foto JPEG, PNG o WebP. | La imagen no es válida. Elige una foto JPEG, PNG o WebP. | The image is not valid. Choose a JPEG, PNG or WebP photo. | infrastructure/images (`LocalImageStore`: format no admès, fitxer malmès o massa píxels; TG-96) |
| `IMAGE_TOO_LARGE` | 413 | `PayloadTooLargeError` | No | La imatge pot ocupar com a màxim 5 MB. | La imagen puede ocupar como máximo 5 MB. | The image can be at most 5 MB. | application/posts (TG-96). Per sobre de 6 MB talla el proxy (`security-headers.conf`) amb el mateix 413 en problem+json i aquest `code` |
| `MEDIA_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | No s'ha pogut desar la imatge. Torna-ho a provar d'aquí a una estona. | No se ha podido guardar la imagen. Vuelve a intentarlo en un rato. | The image could not be saved. Please try again in a while. | infrastructure/images (el volum de media no es pot escriure o un fitxer no es pot esborrar; TG-96) |

Textos de `POST_REJECTED` (TG-812) aprovats per la persona responsable (08/12/2026).

## Codis del vot de la millor foto (TG-67)

Proposta pendent d'aprovació a la review. `EVENT_NOT_FOUND` i `POST_NOT_FOUND` són els de les publicacions.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `PHOTO_VOTE_OWN_POST` | 422 | `BusinessRuleViolation` | No | No pots votar la teva pròpia foto. | No puedes votar tu propia foto. | You can't vote for your own photo. | domain/posts |
| `PHOTO_VOTE_NO_IMAGE` | 422 | `BusinessRuleViolation` | No | Aquesta publicació no té foto. | Esta publicación no tiene foto. | This post has no photo. | domain/posts |
| `PHOTO_VOTE_WRONG_EVENT` | 422 | `BusinessRuleViolation` | No | Aquesta foto és d'un altre esdeveniment. | Esta foto es de otro evento. | This photo is from another event. | domain/posts |

## Codis de les escriptures sense connexió (TG-66)

Codi aprovat per Raquel (04/12/2026, TG-66) i textos ca/es/en, els dels locales, el 08/12/2026 (review de la PR #272: l'error també pot sortir amb connexió). El problem+json porta l'extensió `current`: el recurs tal com és ara, amb el mateix esquema que la resposta del GET (`PostStaleWriteProblem`, `OutingStaleWriteProblem` a l'OpenAPI).

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `STALE_WRITE` | 409 | `StaleWriteError` (`ConflictError`, amb `current`) | No | Hi ha una versió més nova al servidor i s'ha conservat aquella. | Hay una versión más reciente en el servidor y se ha conservado esa. | The server has a newer version, and that one was kept. | domain/shared (`last_write_wins`); el llancen els repositoris de posts i outings en un `PATCH` o `DELETE` amb `client_updated_at` més antic que l'`updated_at` desat |

## Codis de les publicacions de 24 h (TG-68)

Textos de `STORY_NOT_FOUND` aprovats per la persona responsable (08/12/2026). Les publicacions de 24 h reutilitzen `EVENT_NOT_FOUND`, `INVALID_IMAGE`, `IMAGE_TOO_LARGE` i `MEDIA_UNAVAILABLE` (secció de TG-628), `RATE_LIMITED` i `FORBIDDEN`, sense codis nous.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `STORY_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta foto ja no està disponible. | Esta foto ya no está disponible. | This photo is no longer available. | application/stories (no existeix o ja ha caducat) |

## Codis de les subscripcions a esdeveniments (TG-53)

Textos aprovats per la persona responsable (TG-53, 17/11/2026). `EVENT_NOT_FOUND` és a la secció de TG-628 i també el llança `application/events` (subscripcions).

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `EVENT_ALREADY_ENDED` | 409 | `ConflictError` | No | Aquest esdeveniment ja ha acabat. | Este evento ya ha terminado. | This event has already ended. | domain/events |

## Codis dels punts de trobada (TG-352)

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `MEETING_POINTS_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | Ara no podem recomanar locals. Torna-ho a provar d'aquí a una estona. | Ahora no podemos recomendar locales. Vuelve a intentarlo en un rato. | We can't recommend places right now. Please try again in a while. | application/meeting_points (constant; `SpotwiseSpaceClient` la llança si Spotwise no respon en 5 s, no s'hi pot connectar, respon 4xx/5xx o un cos que no és una llista JSON) |
| `WEATHER_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | (pendent, TG-71) | (pendent, TG-71) | (pendent, TG-71) | application/observation_zones (constant; `OpenMeteoCloudForecastClient` la llança si Open-Meteo no respon, respon 4xx/5xx o una previsió inservible, i `SkyConditionsService` la propaga si no hi ha cap previsió desada que cobreixi l'instant; TG-69) |

## Codis de les zones recomanades (TG-71, TG-72)

Els defineix el backend de TG-71 (`GET /api/observation-zones/recommended`, encara no publicat a `develop`); el client de TG-72 ja els tradueix (`frontend/locales/`, clau `errors.<CODE>`).

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `OBSERVATION_TIME_OUT_OF_RANGE` | 422 | `ValidationError` | No | Encara no hi ha previsió per a aquest esdeveniment. | Todavía no hay previsión para este evento. | There is no forecast for this event yet. | application/observation_zones (TG-71; `at` fora de l'interval ara..ara + 15 dies; el client no reintenta, TG-72) |
| `WEATHER_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | Ara no podem consultar el temps. Torna-ho a provar d'aquí a una estona. | Ahora no podemos consultar el tiempo. Vuelve a intentarlo en un rato. | We can't check the weather right now. Please try again in a while. | application/observation_zones (TG-71; sense previsió ni cap desada; el client mostra el missatge amb reintent, TG-72) |

## Codis de les denúncies (TG-80)

Textos aprovats per la persona responsable (TG-80). `INSUFFICIENT_ROLE` (cua de moderació d'un rol sense permís) és a la secció d'autenticació.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `ALREADY_REPORTED` | 409 | `ConflictError` | No | Ja has denunciat aquest contingut. | Ya has denunciado este contenido. | You have already reported this content. | infrastructure/reports (restricció única denunciant + contingut; `POST /api/reports`) |
| `REPORTED_CONTENT_NOT_FOUND` | 404 | `NotFoundError` | No | Aquest contingut ja no existeix. | Este contenido ya no existe. | This content no longer exists. | application/reports (el contingut no existeix o la persona no el pot veure) |
| `CANNOT_REPORT_OWN_CONTENT` | 422 | `BusinessRuleViolation` | No | No pots denunciar el teu propi contingut. | No puedes denunciar tu propio contenido. | You cannot report your own content. | application/reports |
| `REPORT_DETAILS_TOO_LONG` | 422 | `ValidationError` | No | Els detalls no poden passar de 500 caràcters. | Los detalles no pueden superar los 500 caracteres. | Details cannot be longer than 500 characters. | domain/reports (més de 500 caràcters un cop netejats; el camp de l'app ja limita a 500) |
| `REPORT_NOT_FOUND` | 404 | `NotFoundError` | No | Aquesta denúncia ja no existeix. | Esta denuncia ya no existe. | This report no longer exists. | application/reports (resoldre una denúncia inexistent; cua de moderació) |
| `REPORT_ALREADY_RESOLVED` | 409 | `ConflictError` | No | Aquesta denúncia ja s'ha resolt. | Esta denuncia ya se ha resuelto. | This report has already been resolved. | domain/reports (resoldre una denúncia que ja no és pendent; cua de moderació) |
| `INVALID_REPORT_RESOLUTION` | 422 | `ValidationError` | No | (no arriba al client) | (no arriba al client) | (no arriba al client) | domain/reports (resoldre com a `pending`: el client només envia `reviewed` o `dismissed`) |

## Codis de la supervisió del panell (TG-79)

Textos pendents d'aprovació a la review de la PR de TG-79. Clau i18n `errors.<CODE>` als tres idiomes.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `SUPERVISION_INVALID_CURSOR` | 422 | `ValidationError` | No | No s'han pogut carregar més esdeveniments. Torna a carregar la llista. | No se han podido cargar más eventos. Vuelve a cargar la lista. | More events could not be loaded. Reload the list. | application/supervision (`cursor` de `GET /api/admin/events` que l'API no ha donat) |
| `SUPERVISION_INVALID_RANGE` | 422 | `ValidationError` | No | La data final no pot ser anterior a la inicial. | La fecha final no puede ser anterior a la inicial. | The end date can't be before the start date. | domain/supervision (`starts_to` anterior a `starts_from`) |

## Codis de la gestió d'usuaris (TG-78)

Textos aprovats per la persona responsable de TG-78 (review de la PR #217). Les claus i18n `errors.<CODE>` del frontend arriben amb la PR del panell (PR 2 de 2).

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `CANNOT_SUSPEND_SELF` | 409 | `ConflictError` | No | No pots suspendre el teu propi compte. | No puedes suspender tu propia cuenta. | You can't suspend your own account. | domain/users (`PUT /api/admin/users/{user_id}/suspension` sobre el compte propi) |
| `CANNOT_SUSPEND_ADMIN` | 409 | `ConflictError` | No | No es pot suspendre un compte d'administració. | No se puede suspender una cuenta de administración. | An admin account can't be suspended. | domain/users |
| `ACCOUNT_ALREADY_SUSPENDED` | 409 | `ConflictError` | No | Aquest compte ja està suspès. | Esta cuenta ya está suspendida. | This account is already suspended. | domain/users |
| `ACCOUNT_NOT_SUSPENDABLE` | 409 | `ConflictError` | No | Aquest compte no es pot suspendre ni reactivar. | Esta cuenta no se puede suspender ni reactivar. | This account can't be suspended or reactivated. | domain/users (compte esborrat o vetat; suspendre i reactivar) |
| `INVALID_USER_CURSOR` | 422 | `ValidationError` | No | No s'han pogut carregar més usuàries. Torna a carregar la llista. | No se han podido cargar más usuarias. Vuelve a cargar la lista. | More users could not be loaded. Reload the list. | application/users (`cursor` de `GET /api/admin/users` que l'API no ha donat) |
| `SUSPENSION_REASON_EMPTY` | 422 | `ValidationError` | No | Escriu el motiu de la suspensió. | Escribe el motivo de la suspensión. | Enter the reason for the suspension. | domain/users (motiu buit un cop netejat) |
| `SUSPENSION_REASON_TOO_LONG` | 422 | `ValidationError` | No | El motiu no pot passar de 500 caràcters. | El motivo no puede superar los 500 caracteres. | The reason can't be longer than 500 characters. | domain/users (més de 500 caràcters un cop netejat) |

## Codis del minijoc (TG-97)

Textos pendents d'aprovació a la review de la PR de TG-97. Clau i18n `errors.<CODE>` als tres idiomes. `MINIGAME_TEXT_EMPTY`, `MINIGAME_OPTIONS_DUPLICATED`, `MINIGAME_TRANSLATION_MISSING` i `MINIGAME_ROUND_INVALID` només validen el banc i les rondes del servidor: no arriben al client.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `MINIGAME_CANNOT_CHALLENGE_SELF` | 422 | `BusinessRuleViolation` | No | No et pots reptar a tu mateix. | No puedes retarte a ti mismo. | You can't challenge yourself. | domain/minigame |
| `MINIGAME_NO_CONVERSATION` | 422 | `BusinessRuleViolation` | No | Només pots reptar algú amb qui tinguis una conversa. | Solo puedes retar a alguien con quien tengas una conversación. | You can only challenge someone you have a conversation with. | application/minigame (sense conversa directa o amb un bloqueig) |
| `MINIGAME_CHALLENGE_NOT_FOUND` | 404 | `NotFoundError` | No | Aquest repte no existeix. | Este reto no existe. | This challenge doesn't exist. | domain/minigame (també si la sessió no hi juga) |
| `MINIGAME_CHALLENGE_EXPIRED` | 409 | `ConflictError` | No | Aquest repte ha caducat. | Este reto ha caducado. | This challenge has expired. | domain/minigame (48 hores) |
| `MINIGAME_ALREADY_PLAYED` | 409 | `ConflictError` | No | Ja has jugat aquest repte. | Ya has jugado este reto. | You've already played this challenge. | domain/minigame |
| `MINIGAME_NOT_STARTED` | 409 | `ConflictError` | No | La partida no ha començat. Torna a obrir el repte. | La partida no ha empezado. Vuelve a abrir el reto. | The game hasn't started. Open the challenge again. | domain/minigame (respostes sense demanar la ronda) |
| `MINIGAME_ANSWERS_INVALID` | 422 | `ValidationError` | No | No s'han pogut enviar les respostes. Torna-ho a provar. | No se han podido enviar las respuestas. Inténtalo de nuevo. | The answers couldn't be sent. Please try again. | domain/minigame |

## Codis de la moderació de continguts (TG-101)

Els llança el client del servei `moderation`; cap endpoint no els retorna encara. Textos ca/es/en **pendents** (decisió de la persona responsable): sense clau i18n al frontend.

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `MODERATION_UNAVAILABLE` | 503 | `ExternalServiceError` | Sí | (pendent, preguntar) | (pendent) | (pendent) | application/moderation (constant; `HttpContentEvaluator` la llança si el servei no respon a temps, no s'hi pot connectar, respon un estat que no és 200, 400, 413 ni 422, o un cos inservible; TG-101) |
| `MODERATION_REJECTED_INPUT` | 422 | `ValidationError` | No | (pendent, preguntar) | (pendent) | (pendent) | application/moderation (constant; `HttpContentEvaluator` la llança si el servei respon 400, 413 o 422, i també, sense cridar-lo, si el text no es pot codificar en UTF-8; TG-101) |
| `MODERATION_REVIEW_CONFLICT` | 409 | `ConflictError` | No | Aquest contingut ja no està pendent de revisió: s'ha resolt, esborrat o editat. | Este contenido ya no está pendiente de revisión: se ha resuelto, borrado o editado. | This content is no longer awaiting review: it was resolved, deleted or edited. | domain/shared (constant a `moderation.py`; `ModerationStatus.reviewed` si el contingut no és `in_review` i `Post.resolve_review` si la versió no és l'actual; TG-812) |
| `MODERATION_REVIEW_NOT_FOUND` | 404 | `NotFoundError` | No | Aquest contingut ja no és a la cua de revisió. Torna a carregar la llista. | Este contenido ya no está en la cola de revisión. Vuelve a cargar la lista. | This content is no longer in the review queue. Reload the list. | domain/moderation (constant a `errors.py`; `ModerationReviews.resolve` si no hi ha cap revisió amb aquest id; TG-812) |

Textos de `MODERATION_REVIEW_CONFLICT` i `MODERATION_REVIEW_NOT_FOUND` (TG-812) aprovats per la persona responsable (08/12/2026).

## Taula plantilla

| Code | Status | Classe | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `EVENT_NOT_FOUND` (exemple) | 404 | `NotFoundError` | No | (pendent, preguntar) | (pendent) | (pendent) | domain/event |
| `<ENTITAT>_<MOTIU>` | `<status>` | `<classe>` | Sí/No | | | | `<mòdul>` |

## Fitxa per afegir un codi

1. Nom i status (confirmats per l'humà).
2. Classe de la jerarquia (`NotFoundError`, `BusinessRuleViolation`, `ConflictError`, `ValidationError`, `UnauthorizedError`, `ForbiddenError`, `ExternalServiceError`); el status el dona `STATUS_BY_ERROR`.
3. Recuperable? (decideix l'acció "Reintentar" del toast).
4. Textos ca/es/en aprovats.
5. Clau i18n al frontend + test de presència dels 3 idiomes.
6. Fila a aquesta taula.

## Codis dels seguiments (TG-62)

Textos aprovats per la persona responsable (TG-62, 09/12/2026). `USER_NOT_FOUND` (404) és el de la secció del xat directe.

| Code | Status | Classe / origen | Recuperable | ca | es | en | Origen |
|---|---|---|---|---|---|---|---|
| `CANNOT_FOLLOW_SELF` | 422 | `BusinessRuleViolation` | No | No et pots seguir a tu mateix. | No puedes seguirte a ti mismo. | You can't follow yourself. | domain/follows (`Follow.create`: seguir-se a un mateix; `POST /api/users/{user_id}/follow`; TG-62) |
| `USER_NOT_FOLLOWABLE` | 422 | `BusinessRuleViolation` | No | No pots seguir aquest compte ara mateix. | No puedes seguir esta cuenta ahora mismo. | You can't follow this account right now. | domain/follows (`ensure_followable`: el compte a seguir és suspès o bandejat; TG-62) |
| `FOLLOW_BLOCKED` | 422 | `BusinessRuleViolation` | No | No pots seguir aquest usuari. | No puedes seguir a este usuario. | You can't follow this user. | application/follows (algun dels dos usuaris bloqueja l'altre; el text no ha de revelar qui bloqueja; TG-62) |
| `INVALID_FOLLOW_CURSOR` | 422 | `ValidationError` | No | No s'ha pogut carregar la llista. Torna-ho a provar. | No se ha podido cargar la lista. Inténtalo de nuevo. | We couldn't load the list. Please try again. | application/follows (cursor de `GET /api/users/{user_id}/followers` o `/following` que l'API no ha emès; TG-62) |

## Errors d'APIs externes (a decidir amb l'humà per cada proveïdor)

| Proveïdor | Si cau, amb cache | Si cau, sense cache |
|---|---|---|
| NASA (APOD...) | Retorna la cache (Redis), sense 500 | `ExternalServiceError` (503) amb codi propi |
| Google JWKS | Claus en memòria | `ExternalServiceError` `IDENTITY_PROVIDER_UNAVAILABLE` (503, US #44) |
| Fonts d'esdeveniments (Launch Library 2, USNO, Skyfield, catàleg) | Es serveixen els esdeveniments desats a PostgreSQL; la font no es torna a cridar en 15 min | Igual: `EVENT_SOURCE_UNAVAILABLE` no arriba al client, mai un 5xx (TG-50, ADR-0031) |
| Spotwise (espais) | Només dins del TTL de 5 min (per perfil i ubicació arrodonida a 3 decimals) es retorna la recomanació desada a Redis, sense cridar Spotwise. Un cop caducada no es serveix mai: no hi ha fallback amb dades caducades (decisió de la persona, TG-352) | `ExternalServiceError` `MEETING_POINTS_UNAVAILABLE` (503), mai un 500; no es desa res. També si ja s'han fet 60 crides a Spotwise en l'últim minut (límit de sortida per procés) (TG-352) |
| Open-Meteo (núvols) | Previsió desada a Redis: 1 h fresca (com a molt fins a mitjanit UTC); si falla, l'última bona fins a 24 h, i no es torna a cridar en 15 min (TG-69, ADR-0037) | `ExternalServiceError` `WEATHER_UNAVAILABLE` (503), mai un 500; no es desa cap previsió (TG-69) |
| Contaminació lumínica | No es consulta: classe de Bortle fixa per zona a `zones.json` (TG-69, ADR-0037) | — |
| Servei `moderation` (intern) | Sense cache: cada avaluació crida el servei | `ExternalServiceError` `MODERATION_UNAVAILABLE` (503), mai un `allow` per defecte; sense reintents al client (TG-101) |
| Altres (Kev-4B, FCM) | Pregunta a l'humà | Pregunta a l'humà |

Les files de NASA i Google JWKS fixen el comportament acordat per aquests proveïdors; per als altres no n'hi ha cap d'acordat: no n'inventis de nous i pregunta a l'humà.
