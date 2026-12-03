---
titol: "Sessió 2026-12-02: TG-75 recordatoris d'esdeveniments amb el planificador"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-75"]
font: "Taiga: US TG-75 (tasques #771 a #777; absorbeix TG-94); decisions d'Oriol (02/12/2026); PR apilades #206, #207, #209 i #210 (fusió amb squash); codi a backend/app/*/notifications/ i frontend/src/features/notifications/"
etiquetes: [sessio, sprint-3, notificacions, push, planificador]
---

# Sessió 2026-12-02 · TG-75 (recordatoris d'esdeveniments)

## Objectiu

Fer que el planificador intern avisi per push, una sola vegada per antelació i en l'idioma de cada persona, dels esdeveniments que li interessen, reutilitzant les peces de TG-73 (FCM i dispositius), TG-74 (preferències) i TG-88 (APScheduler); i que el toc sobre l'avís porti a l'esdeveniment.

## Què s'ha fet

Pila de tres PR (#206, #207 i #209) amb TDD estricte (`test:` en vermell abans del `feat:`):

- **Domini i ports (TG-771):** `select_lead_time`, `reminder_lead_times`, `build_reminder` (plantilles ca/es/en), `DeliveryStatus`, `ReminderCandidate` i els ports `ReminderAudience` i `ReminderDeliveryLog`.
- **Persistència (TG-772):** taula `event_notification_deliveries` (migració `e5a2c8f1b7d3`, `UNIQUE (user_id, event_id, lead_time)`), `SqlReminderDeliveryLog` (`claim` amb `ON CONFLICT DO NOTHING`), `SqlReminderAudience` i `preference_matches` extret de `list_matching`.
- **Servei i tasca (TG-773, TG-774):** `EventNotificationService` (`run`, `send_test`), tasca `event-notifications` a `register_jobs`, servei construït al `lifespan`, variable `EVENT_NOTIFICATIONS_INTERVAL_SECONDS` a les plantilles d'entorn i als README.
- **Push de prova i canal (TG-775):** `POST /api/admin/events/{event_id}/push-test`, `android_channel_id` a `PushNotification` i a l'`AndroidConfig` de `FirebasePushSender`, OpenAPI i `schema.d.ts` regenerats.
- **Frontend (TG-776):** presentació en primer pla i canal `event-reminders` (textos ca/es/en), lectura del `data`, navegació en tocar (`useReminderNavigation`), `useReminderEvent` al mapa amb `?eventId=` i error descartable «ja no està disponible» a `MapStatus`, icona, color i canal per defecte de `expo-notifications` a `app.json`.
- **Vault i DoD (TG-777):** aquesta nota, l'ADR i les actualitzacions de baix.

### Troballes de la review que s'han corregit

- Apagat no manava sobre la subscripció: [[2026-12-02-tg-75-apagat-no-manava-sobre-la-subscripcio]].
- `run()` no aïllava els errors fora del push: [[2026-12-02-tg-75-run-no-aillava-els-errors-fora-del-push]].
- Un enviament sense dispositius es comptava com a enviat: [[2026-12-02-tg-75-enviament-sense-dispositius-comptava-com-a-enviat]].
- Els hooks del frontend actualitzaven estat dins d'efectes, contra les regles de React: es van reescriure per treure'n els `setState` (`53f9b4ca`). `useReminderEvent` fa servir `useRef` per seguir els identificadors de cerca i de paràmetre.
- Aquesta troballa de la review queda registrada a [[2026-12-03-tg-75-setstate-dins-dun-efecte]].
- El canal i el handler només s'aplicaven amb la sessió llesta: [[2026-12-02-tg-75-canal-i-handler-d-avisos-nomes-amb-la-sessio]].
- Tornar a muntar el layout repetia la navegació a un avís tractat: [[2026-12-02-tg-75-navegacio-fantasma-en-tornar-a-muntar-el-layout]].
- El handler de primer pla mostrava també els push del xat: [[2026-12-02-tg-75-handler-de-primer-pla-tambe-s-aplicava-al-xat]].
- `router.push` apilava un mapa nou per recordatori: [[2026-12-02-tg-75-router-push-apilava-mapes]].
- Durant el desenvolupament: [[2026-12-02-tg-75-fixture-d-usuari-sense-categories-trencava-la-invariant]].

## Decisions preses

Decisió principal a [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]; matís a [[0031-fonts-d-esdeveniments-sota-demanda]].

- **Apagat mana sobre la subscripció** (Oriol, 02/12/2026): una preferència desada sense categories no rep l'avís encara que l'usuari estigui subscrit.
- **El toc obre l'`EventSheet` del mapa** (`/map?eventId=`) de moment (Oriol, 02/12/2026); quan la US #55 tingui `/events/[id]` s'ha de canviar, anotat a la #55.
- Un enviament fallit o sense dispositius assolits queda `failed` i no es reintenta ([[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]).
- El job refresca les fonts amb `EventService.upcoming(7)` amb el mateix cache i TTL; no les precarrega pel seu compte.
- TG-94 (idioma dels push) queda absorbida per TG-75.

## Canvis al vault

- Nova: [[0040-recordatoris-d-esdeveniments-amb-el-planificador]] i enllaç a [[00-index]]; nota de matís a [[0031-fonts-d-esdeveniments-sota-demanda]].
- Actualitzades: [[model-de-domini#Recordatoris d'esdeveniments i registre de lliuraments (implementat)]], [[api#Recordatoris d'esdeveniments (TG-75)]], [[serveis-externs#FCM]], [[backend-hexagonal#Planificador]], [[frontend#Recordatoris d'esdeveniments (TG-75)]] i [[postgres]].
- README del backend (en, ca, es): secció «Recordatoris d'esdeveniments».
- Errors: les vuit notes enllaçades més amunt.

## Pendent / següents passos

- [ ] Limitacions assumides a l'ADR: cost O(esdeveniments × usuaris) per execució (si creix, `claim` per lots i filtre per antelació arribada), possible pèrdua d'un avís si el procés mor entre el `claim` i l'enviament, un sol procés sense bloqueig de Redis (#88) i excepcions d'import-linter `notifications` → `events` (alternativa: `Protocol` `UpcomingEvents` al domini).
- [ ] Quan la #55 tingui `/events/[id]`, canviar la destinació del toc a `useReminderNavigation`.
- [ ] Distingir un esdeveniment acabat d'un d'eliminat al toc d'un recordatori consultant-lo per identificador (avui el mapa només té avui i 30 dies; el missatge és neutre).
- [ ] Prova manual en un dispositiu Android real (banner en primer pla, canal i toc en fred i en calent).
- [ ] Revisió d'una persona que no sigui l'autora i CI verda a cada PR de la pila.

## US de Taiga

- TG-75 (absorbeix TG-94)
