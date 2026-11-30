---
titol: "Sessió 2026-11-30: FCM i registre de tokens de dispositiu (TG-73)"
tipus: sessio
estat: vigent
data: "2026-11-30"
us: ["TG-73"]
font: "TG-73 (tasques de backend, frontend, infra i documentació #465); branca feature/TG-73-fcm-frontend"
etiquetes: [sessio, push, fcm, backend, frontend, android]
---

# Sessió 2026-11-30 · FCM i registre de tokens de dispositiu

## Objectiu

Portar notificacions push reals a Android: registre dels tokens de dispositiu, enviament amb FCM i substitució del `NoopPushNotifier` del xat directe (TG-65). Tasca #465: documentació.

## Què s'ha fet

- **Domini i serveis (`app/domain|application/devices`):** `DeviceRegistration`, ports `DeviceRegistry` i `PushSender`, `DeviceService` (`register`, `unregister`, `unregister_quietly`) i `PushService.send_to_user` (purga els `INVALID_TOKEN`, no els transitoris).
- **Persistència:** taula `device_registrations` (migració `c4e8a1d7b392`).
- **Adaptador FCM:** `FirebasePushSender` (`firebase-admin` 7.7.0, `send_each_async`, trossos de 500, temps d'espera, sense reintents), `DisabledPushSender` sense credencials, `FCM_CREDENTIALS_JSON` i `FCM_TIMEOUT_SECONDS`; l'aplicació de Firebase es tanca a l'aturada del `lifespan`.
- **Xat directe:** `FcmPushNotifier` implementa `PushNotifier` (signatura intacta) amb `SqlSenderNameLookup`; retirat el `TODO(TG-73)`.
- **API:** `POST /api/devices`, `POST /api/devices/unregister`, baixa opcional al `POST /api/auth/logout` (`device_token`) i `POST /api/admin/devices/push-test` (admin).
- **Frontend (Android):** `useDeviceRegistration`, `NotificationsNotice` (ca/es/en), baixa del dispositiu en tancar sessió; reavaluació del permís en tornar dels ajustos del sistema (`AppState`, només mentre és `denied`); franja sense doble *safe area*, amb *live region* sempre muntada, animació que respecta *reduce motion* i descart esborrat en tancar sessió; `expo-notifications` 58.1.6 i `googleServicesFile` a `app.json`.
- **Infra:** l'APK escriu `google-services.json` des d'un secret abans del `prebuild`; `FCM_CREDENTIALS_JSON` a `infra/.env.example`.
- **Documentació:** vegeu «Canvis al vault» i els README de `backend/` i `frontend/` (ca, es i en).

## Decisions preses

[[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]. En resum:

- El criteri 12 s'implementa dins de la US (#77 ja és fusionat i aporta `require_role`).
- `InvalidArgumentError` es tracta com a token invàlid (criteri 7), amb el risc assumit que un payload invàlid futur purgui tokens.
- Sense límit de dispositius per usuari ni *rate limit* (fora d'abast; limitació anotada).
- Esborrat de compte: els dispositius cauen per `CASCADE` només amb l'esborrat real.
- `Message.token` emet un `DeprecationWarning` a `firebase-admin` 7.7; migrar a `fid` més endavant.
- Rutes definitives, que substitueixen les «provisionals» de la US.

## Canvis al vault

- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]] (nova) i l'índex [[00-index]].
- [[serveis-externs]]: secció FCM.
- [[model-de-domini]]: `DeviceRegistration` i el push del xat directe.
- [[api]], [[chat]] i [[frontend]]: endpoints, configuració, registre del token i franja de notificacions.
- [[gitflow]]: salts de línia i soroll de diff.
- Errors de testing: [[2026-11-30-tg-73-crlf-a-quinze-fitxers]], [[2026-11-30-tg-73-text-de-2000-caracters-rebutjat-pel-domini]], [[2026-11-30-tg-73-test-del-hook-sense-await-de-l-unmount]] i [[2026-11-30-tg-73-logout-amb-device-token-que-no-es-text]].

## Pendent / següents passos

- [x] Projecte de Firebase `perseida-a6d24` creat (sense Analytics ni Gemini), app Android `app.perseida` registrada, `google-services.json` i clau del compte de servei descarregats; es guarden fora del repositori (30/11/2026).
- [x] Secret de repositori `FCM_CREDENTIALS_JSON` creat amb `gh` (JSON en una sola línia). Credencials comprovades contra FCM real: un token fals dona `INVALID_TOKEN`.
- [x] Secret de repositori `GOOGLE_SERVICES_JSON_BASE64` creat amb `gh` (base64 de `google-services.json`); l'APK el llegeix a `android-release.yml`. Pendent humà: confirmar que l'entorn `android-release` el pot llegir en una execució real.
- [ ] **Humà:** prova real en un dispositiu Android (no funciona a Expo Go): registre, rebre un missatge del xat directe amb l'app tancada, baixa en tancar sessió i `push-test` d'admin.
- [ ] Aprovació de les PR per una persona que no sigui l'autora.
- [ ] Passar la US i les tasques a Done a Taiga.
- [ ] Notificacions programades (#75): usaran `PushSender.send` i `DeviceRegistry.tokens_of`.
- [ ] Migrar `Message.token` a `fid` quan `firebase-admin` ho exigeixi.
- [ ] Afegir `PUSH_UNAVAILABLE` al catàleg de codis de la skill `gestio-errors` (`.agents/skills/gestio-errors/references/cataleg-codis.md`, amb `sync-skills`); no s'ha fet en aquesta tasca.

## US de Taiga

- TG-73
