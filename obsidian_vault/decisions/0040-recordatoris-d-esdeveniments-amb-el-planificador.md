---
titol: "Recordatoris d'esdeveniments amb el planificador: destinataris, antelació i registre de lliuraments"
tipus: adr
estat: acceptada
data: "2026-12-02"
us: ["TG-75", "TG-94"]
font: "TG-75 (tasques #771 a #777) i decisions de la persona responsable (Oriol, 02/12/2026); backend/app/domain/notifications/reminders.py, backend/app/application/notifications/event_notification_service.py, backend/app/infrastructure/notifications/ i backend/app/infrastructure/scheduler/; frontend/src/features/notifications/"
etiquetes: [adr, notificacions, push, planificador, backend, frontend, android]
---

# ADR-0040 · Recordatoris d'esdeveniments amb el planificador: destinataris, antelació i registre de lliuraments

## Context

TG-73 ([[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]) va deixar el mecanisme d'enviament (`PushService.send_to_user`) i TG-74 les preferències de notificació (categories, antelacions 1 h / 1 d / 7 d i proximitat). TG-88 va deixar l'APScheduler dins del procés de l'API ([[0003-un-sol-proces-fastapi]]) amb un punt únic de registre de tasques. TG-75 ha de fer servir les tres peces: avisar cada persona abans que comenci un esdeveniment que li interessa, **una sola vegada per antelació**, en el seu idioma, i que el toc sobre l'avís porti a l'esdeveniment. Cal decidir a qui s'envia, quan, com no es repeteix, d'on surten els esdeveniments i com ho tracta l'app. La US #94 (push en l'idioma de l'usuari) es va fusionar amb aquesta ([[2026-10-30-planificacio-sprint-2]]) i queda absorbida.

## Decisió

> [!note] Canvi posterior (TG-864)
> Ja no hi ha radi: la preferència coincideix només per categoria ([[0050-interruptors-per-tipus-d-avis-sense-proximitat]]).

**Destinataris** (`SqlReminderAudience.candidates_for`, una sola consulta per esdeveniment). Rep l'avís l'usuari **actiu** (no suspès, ni *banned*, ni esborrat) amb **almenys un dispositiu** registrat i que compleixi un d'aquests tres casos:

1. Està **subscrit** a l'esdeveniment ([[0031-fonts-d-esdeveniments-sota-demanda]] i la subscripció de TG-53), sense filtre de categoria ni de radi; fa servir les antelacions de la seva preferència o, si no en té, 1 dia.
2. La seva **preferència desada coincideix** amb l'esdeveniment: té la categoria i, si l'esdeveniment té ubicació, no té punt de proximitat o l'esdeveniment és dins del seu radi (`preference_matches`, la mateixa expressió que `list_matching` de TG-74).
3. **Mai no ha desat cap preferència**: s'hi apliquen els valors per defecte de TG-74 (totes les categories, 1 dia, sense radi).

> [!important] Decisió de producte (Oriol, 02/12/2026)
> Una preferència desada amb **0 categories** (notificacions apagades) **no rep l'avís, encara que l'usuari estigui subscrit a l'esdeveniment**: apagat mana sobre la subscripció. Ho decideix `reminder_lead_times` (retorna cap antelació si no hi ha categories, tingui o no antelacions), no la consulta, que sí retorna l'usuari.

**Antelació** (`select_lead_time`, funció pura del domini). Una antelació «ha arribat» des de `starts_at - antelació` fins que l'esdeveniment comença; **mai** s'avisa d'un esdeveniment que ja ha començat. D'entre les antelacions arribades i encara no registrades s'envia només la **més propera** a l'esdeveniment; les més llunyanes que no s'han enviat es registren com a **saltades** (`skipped`). Si la més propera arribada ja és registrada, no s'envia res.

**Registre de lliuraments** (taula `event_notification_deliveries`, migració `e5a2c8f1b7d3`): una fila per `(user_id, event_id, lead_time)` amb `status` `sent`, `skipped` o `failed`, `UNIQUE (user_id, event_id, lead_time)` i FK `ON DELETE CASCADE` a `users` i `astronomical_events`. Abans d'enviar es **reclama** l'entrada (`claim`: `INSERT ... ON CONFLICT DO NOTHING RETURNING id`); només qui la insereix envia, de manera que dues execucions concurrents o repetides no envien mai dos cops. Un enviament que **falla, o que no arriba a cap dispositiu, queda `failed` i no es reintenta** ([[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]: push *best effort*, sense reintents).

> [!note] Canvi respecte del primer disseny
> El primer disseny comptava com a enviat un enviament amb 0 dispositius assolits (p. ex. tots els tokens eren invàlids). La review ho va rebutjar: ara `reached == 0` marca `failed` i compta com a error. Vegeu [[2026-12-02-tg-75-enviament-sense-dispositius-comptava-com-a-enviat]].

**Tasca periòdica.** `EventNotificationService.run()` es registra a `register_jobs(scheduler, event_notifications, *, interval_seconds)` amb l'identificador `event-notifications` i l'interval `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` (300 s per defecte, > 0). El servei es construeix **al `lifespan`** amb les mateixes classes que els proveïdors HTTP ([[0017-injeccio-de-dependencies-i-services-singleton]]) i es desa a `app.state.event_notification_service`, també amb el planificador desactivat (l'endpoint de prova l'usa). `run()` **no llança mai**: un error en carregar els esdeveniments, en un esdeveniment o en un usuari es registra i no atura la resta; no carrega l'audiència d'un esdeveniment que ja ha començat o que és a més de 7 dies. Retorna un `RunSummary` (`events_reviewed`, `sent`, `skipped`, `errors`).

**Refresc de fonts des del job, matís d'ADR-0031.** `run()` obté els esdeveniments amb `EventService.upcoming(7)`, el mateix servei i el mateix cache de Redis i TTL que les peticions HTTP. El job **no precarrega les fonts pel seu compte**: només dispara, sota demanda, el refresc que una petició hauria fet, amb la mateixa marca de cache, i per tant no crida cap font més sovint que abans (inclosa la quota d'una crida per hora de Launch Library 2). Això matisa l'alternativa descartada «planificador que precarregui les fonts» d'[[0031-fonts-d-esdeveniments-sota-demanda]].

**Text i idioma.** L'avís va en l'`preferred_language` de l'usuari (ca, es, en); les plantilles són al domini (`build_reminder`). Títol `<categoria> d'aquí a <antelació>` (p. ex. «Pluja de meteors d'aquí a 1 dia»), cos `<títol de l'esdeveniment> · Toca per veure'n els detalls.`; el títol de l'esdeveniment va en l'idioma de la font (anglès, [[contracte-esdeveniments]]). Sense emojis. `data = {type: "event_reminder", event_id, category, lead_time}`.

**Canal d'Android.** El backend envia `android_channel_id = "event-reminders"` (camp nou de `PushNotification`, traduït per `FirebasePushSender` a `AndroidConfig`); l'app crea el canal amb el nom traduït i el fa canal per defecte del connector `expo-notifications`. El banner es mostra **també amb l'app en primer pla** (`setNotificationHandler`), però només per als recordatoris: els push del xat no canvien de comportament. El canal i el handler es creen a l'arrencada de l'app, abans de la sessió, perquè el primer avís ja tingui el seu aspecte.

**Navegació en tocar l'avís** (`useReminderNavigation`, `reminderPayload`): llegeix el `data` sense confiar-hi (qualsevol altre push o un format erroni no navega) i obre `/map?eventId=<id>`.

> [!important] Decisió de producte (Oriol, 02/12/2026)
> De moment el toc obre la **fitxa (`EventSheet`) del mapa**. Quan la US #55 tingui `/events/[id]`, caldrà canviar la destinació; ho té anotat la #55.

**Push de prova d'admin.** `POST /api/admin/events/{event_id}/push-test` (rol `admin`): envia el recordatori de l'esdeveniment **només als dispositius de l'administrador** que fa la crida, amb l'antelació que tocaria ara o 1 dia, en el seu idioma, i **sense registrar** res al registre. 200 `{sent}`; 404 `EVENT_NOT_FOUND`.

## Conseqüències

### Positives

- Cap avís duplicat, encara que el procés es reiniciï o dues execucions se solapin: la `UNIQUE` i el `claim` ho garanteixen a la base de dades.
- Les regles (antelació, preferència, text) són funcions pures del domini, provades sense xarxa ni base de dades.
- Un esdeveniment, un usuari o la lectura sencera poden fallar sense aturar la resta de l'execució.
- El job no afegeix crides a les fonts externes: reutilitza el cache d'[[0031-fonts-d-esdeveniments-sota-demanda]].
- L'usuari controla l'avís: apagar les notificacions mana sobre qualsevol subscripció.

### Negatives (assumides)

- **Cost per execució:** l'audiència es llegeix sencera per a cada esdeveniment dels propers 7 dies i es fa un `claim` per usuari, de manera que el cost és O(esdeveniments × usuaris) per execució. És acceptable a l'escala actual; si creix, caldrà fer els `claim` per lots i filtrar per l'antelació arribada.
- **Pèrdua possible d'un avís:** reclamar abans d'enviar vol dir que, si el procés mor entre el `claim` i l'enviament, l'entrada queda `sent` sense que l'usuari hagi rebut res i no es reintenta.
- **Un sol procés:** no hi ha bloqueig distribuït (Redis); amb diverses rèpliques el `claim` evita els duplicats, però la feina es repetiria (vegeu #88 i [[0003-un-sol-proces-fastapi]]).
- **Excepcions d'import-linter** de `notifications` cap a `events` (el domini, per a `AstronomicalEvent`, i l'aplicació, per a `EventService`, el model i els ports): s'assumeixen com a pragmàtiques. L'alternativa millor és un `Protocol` `UpcomingEvents` propi al domini de notificacions, que la infraestructura connecti, com ja fan `posts` i `outings` amb `EventLookup` ([[backend-hexagonal]]).
- Un enviament fallit o sense dispositius no es reintenta: la persona perd aquell avís (coherent amb ADR-0036).
- El toc obre el mapa i no una pàgina pròpia de l'esdeveniment fins que arribi la #55.

## Alternatives descartades

- **Comptar un enviament amb 0 dispositius assolits com a enviat:** deixava registrat com a lliurat un avís que ningú havia rebut. Descartat a la review.
- **Reintentar els enviaments fallits:** el push és *best effort* ([[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]) i un reintent podria avisar tard d'un esdeveniment ja en marxa.
- **Enviar totes les antelacions arribades, no només la més propera:** si el servidor ha estat aturat, l'usuari rebria tres avisos seguits del mateix esdeveniment.
- **Subscripció per sobre de l'apagat de notificacions:** descartat per decisió de producte; si algú apaga les notificacions no espera cap avís.
- **Filtrar els subscrits per categoria i radi:** subscriure's a un esdeveniment concret és una petició explícita; el filtre només s'aplica a qui no s'hi ha subscrit.
- **Fer servir el planificador per precarregar les fonts:** vegeu [[0031-fonts-d-esdeveniments-sota-demanda]]; el job només dispara el refresc sota demanda.
- **Bloqueig distribuït amb Redis per a l'execució:** fora d'abast; hi ha un sol procés (#88).

## US de Taiga relacionades

- TG-75 (aquesta decisió), amb les tasques #771 a #777
- TG-94 (idioma de l'usuari als push; absorbida per TG-75)
- TG-73 (`PushService`, `DeviceRegistry`), TG-74 (preferències), TG-53 (subscripcions), TG-88 (planificador), TG-50 (`EventService`)
- TG-55 (pàgina `/events/[id]`: cal canviar-hi la destinació del toc)

## Enllaços

- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]], [[0031-fonts-d-esdeveniments-sota-demanda]], [[0003-un-sol-proces-fastapi]], [[0017-injeccio-de-dependencies-i-services-singleton]]
- [[model-de-domini#Recordatoris d'esdeveniments i registre de lliuraments (implementat)]], [[api#Recordatoris d'esdeveniments (TG-75)]], [[serveis-externs#FCM]], [[backend-hexagonal#Planificador]], [[frontend#Recordatoris d'esdeveniments (TG-75)]]
- [[2026-12-02-tg-75-recordatoris-d-esdeveniments]]
