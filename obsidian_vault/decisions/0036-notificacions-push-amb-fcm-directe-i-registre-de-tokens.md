---
titol: "Notificacions push amb FCM directe (firebase-admin) i registre de tokens de dispositiu"
tipus: adr
estat: acceptada
data: "2026-11-30"
us: ["TG-73"]
font: "TG-73 (tasques #465 i anteriors) i decisions de la persona responsable durant la sessió del 2026-11-30; backend/app/infrastructure/push/ i backend/app/infrastructure/devices/"
etiquetes: [adr, push, fcm, backend, android]
---

# ADR-0036 · Notificacions push amb FCM directe (firebase-admin) i registre de tokens de dispositiu

## Context

El xat directe ([[0034-outbox-xat-directe]]) deixava el port `PushNotifier` amb un `NoopPushNotifier` i un `TODO(TG-73)`: l'outbox només el crida si el destinatari no té cap WebSocket obert. TG-73 ha de portar notificacions push reals a Android i un registre dels dispositius de cada usuari. Les US posteriors (notificacions programades, #75) necessiten el mateix mecanisme. Cal un proveïdor, un model de registre i un contracte estable amb l'app.

## Decisió

- **FCM directe des del backend** amb `firebase-admin` 7.7.0 (`messaging.send_each_async`, trossos de 500, sense reintents, amb temps d'espera). El client mòbil obté el token nadiu de FCM (`getDevicePushTokenAsync` d'`expo-notifications`) i el registra al backend. Només Android; iOS (APNs) queda fora d'abast.
- **Domini `app/domain/devices`:** entitat `DeviceRegistration` (`id`, `user_id`, `token` únic de 1 a 4096 caràcters un cop netejat, `platform` `android|ios`, `created_at`, `updated_at`); ports `DeviceRegistry` (`register` és un *upsert* atòmic per token: idempotent i, si el token era d'un altre usuari, el reassigna; `unregister(user_id, token)`; `tokens_of`; `purge`) i `PushSender` (`send(tokens, PushNotification)` retorna un `PushResult` per token: `SENT`, `INVALID_TOKEN` o `TRANSIENT_ERROR`). Serveis `DeviceService` (`register`, `unregister` i `unregister_quietly` per al tancament de sessió) i `PushService.send_to_user`, que purga els `INVALID_TOKEN` i conserva els transitoris. Taula `device_registrations` (migració `c4e8a1d7b392`).
- **Adaptador `FirebasePushSender`:** `UNREGISTERED` i `INVALID_ARGUMENT` són `INVALID_TOKEN`; la resta d'errors per token són `TRANSIENT_ERROR`; una crida sencera caiguda és `ExternalServiceError` `PUSH_UNAVAILABLE`. Credencials a `FCM_CREDENTIALS_JSON` (`SecretStr`) i temps d'espera a `FCM_TIMEOUT_SECONDS`. Sense credencials, o amb un JSON invàlid, s'usa `DisabledPushSender` i l'API arrenca igualment. Detall a [[serveis-externs#FCM]].
- **Xat directe:** `FcmPushNotifier` implementa el port existent `PushNotifier.notify(recipient_id, message)` (signatura intacta). Títol: nom del remitent (`Perseida` si no es troba); cos: el text truncat a 100 caràcters (99 més «…»); `data = {conversation_id}`. Mai propaga errors. `NoopPushNotifier` es conserva només com a doble de prova i s'ha retirat el `TODO(TG-73)`. El contracte per a #75 és `PushSender.send` i `DeviceRegistry.tokens_of`.
- **API:** `POST /api/devices`, `POST /api/devices/unregister` (204 idempotent), `POST /api/auth/logout` amb cos opcional `{device_token}` i `POST /api/admin/devices/push-test` (només `admin`, via `require_role`). Són les rutes definitives i substitueixen les «provisionals» de la US. Detall a [[api#Dispositius i notificacions push (TG-73)]].
- **Logout:** respon 204 sempre; un `device_token` que no és text s'ignora, i si la baixa falla no es dona de baixa (va per `google_sub` i no depèn de l'estat del compte: un compte suspès o esborrat també es dona de baixa), però el tancament de sessió no falla.
- **Frontend:** el hook `useDeviceRegistration` demana el permís, registra el token una sola vegada (marcador a SecureStore) i el torna a enviar si FCM el rota. Si el permís es denega o no hi ha Play Services, una franja descartable ho explica i no es crida el backend. Detall a [[frontend#Notificacions push i registre del dispositiu (TG-73)]].
- **Abast:** el criteri 12 s'implementa dins de TG-73 (el panell d'administració de #77 ja és fusionat i aporta `require_role`).

## Conseqüències

### Positives

- Un sol proveïdor i cap dependència addicional d'Expo: el backend decideix a qui s'envia i amb quina informació.
- Els tokens morts es purguen sols; els errors transitoris no esborren res.
- Cap dada sensible als logs: només els últims 6 caràcters d'un token i mai les credencials.
- El port `PushSender` aïlla el proveïdor: es pot provar tot sense xarxa i canviar-lo sense tocar el domini.
- L'API arrenca sense credencials (entorns locals i CI).

### Negatives (assumides)

- Un `InvalidArgumentError` es tracta com a token invàlid (criteri 7). Si en el futur s'envia un payload invàlid, es purgarien tokens que eren correctes.
- No hi ha límit de dispositius per usuari ni *rate limit* a l'endpoint de registre (fora d'abast; limitació anotada).
- Esborrat de compte: els dispositius cauen per `ON DELETE CASCADE` només amb l'esborrat real de la fila d'usuari.
- `messaging.Message(token=…)` emet un `DeprecationWarning` a `firebase-admin` 7.7: cal migrar a `fid` més endavant.
- Cal infraestructura externa: un projecte de Firebase, el secret `FCM_CREDENTIALS_JSON` al CD i, per a l'APK, `GOOGLE_SERVICES_JSON_BASE64`. No funciona a Expo Go: cal una *build* de desenvolupament o l'APK.
- Sense reintents: una fallada transitòria perd aquella notificació.

## Alternatives descartades

- **Expo Push Service:** afegeix un intermediari i un token propi d'Expo, una dependència més i un altre punt de fallada, quan la US demana explícitament FCM i el backend ja pot enviar directament.
- **Multicast de l'SDK (`send_each_for_multicast`):** un únic missatge idèntic per a tots els tokens. Es prefereix `send_each_async` amb un missatge per token, que dona un resultat individual i permet classificar cada token (`PushResult`) i purgar només els morts.
- **Reintents automàtics:** el push és best effort; un reintent només allargaria la petició (de l'endpoint de prova) sense garantia addicional.

## US de Taiga relacionades

- TG-73
- TG-65 (consumidor: el xat directe)
- TG-77 (aporta `require_role`)

## Enllaços

- [[0034-outbox-xat-directe]], [[0018-errors-rfc-9457-amb-codis-estables]], [[0023-convencions-del-model-de-dades]]
- [[serveis-externs#FCM]], [[model-de-domini#Dispositiu registrat per a push (implementat)]], [[api#Dispositius i notificacions push (TG-73)]], [[chat]]
- [[2026-11-30-tg-73-fcm-i-tokens-de-dispositiu]]
