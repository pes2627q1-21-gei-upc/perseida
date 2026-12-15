---
titol: "Serveis externs"
tipus: arquitectura
estat: vigent
data: "2026-12-15"
us: ["TG-85", "TG-44", "TG-46", "TG-328", "TG-50", "TG-352", "TG-73", "TG-69", "TG-54", "TG-75", "TG-55", "TG-869"]
font: "README.md (arrel), backend/README.md, incepció 1 (NASA Open APIs), incepció 2 §6 i §3, memòria §3.4.1; Taiga: backlog (llistat de US, 2026-10-07); Taiga TG-46 i codi de backend/app/infrastructure/apod/ (2026-10-22); Taiga TG-328, crides a api.nasa.gov i al feed de science.nasa.gov (2026-10-25); Taiga TG-50, crides a ll.thespacedevs.com i aa.usno.navy.mil i codi de backend/app/infrastructure/events/ (2026-11-10); TG-73, backend/app/infrastructure/push/ i decisions de la persona responsable (2026-11-30); TG-55 i ADR-0043 (04/12/2026)"
etiquetes: [arquitectura, integracions, nasa, google, fcm, esdeveniments]
---

# Serveis externs

Serveis de tercers que Perseida no reimplementa. L'API els consulta des del backend, llevat de Google Identity (el client mòbil fa el flux OAuth2).

| Servei | Ús | Qui hi accedeix |
|---|---|---|
| NASA Open APIs | APOD (imatge astronòmica del dia) | API |
| JPL SSD API (CNEOS) | Aproximacions d'asteroides (CAD) i risc d'impacte (Sentry) (TG-54) | API |
| Open-Meteo | Previsió horària de núvols de les zones d'observació (TG-69) | API |
| Google Identity | Inici de sessió: OAuth2 + PKCE; validació de tokens via JWKS | App (OAuth2 + PKCE), API (JWKS) |
| Firebase Cloud Messaging (FCM) | Notificacions push | API |
| Launch Library 2 (The Space Devs) | Llançaments de coets (esdeveniments `launch`) | API |
| USNO (US Naval Observatory) | Eclipsis solars (esdeveniments `solar`) i les seves circumstàncies locals (TG-55) | API |
| Spotwise (grup 21B) | Punts de trobada: biblioteques i cafeteries de Barcelona (TG-352) | API |
| LibreTranslate (contenidor propi, opcional, [[libretranslate]]) | Traducció del títol i l'explicació de l'APOD (TG-869) | API |

## NASA

La incepció 1 cita, entre les NASA Open APIs, APOD, NeoWs, Mars Rover Photos i DONKI (activitat solar i meteorologia espacial). La incepció 2 esmenta també la consulta a NASA/CNEOS sota demanda i amb cache (trajectòria i risc d'asteroides propers, dins un bloc marcat «MAYBE») i una galeria d'imatges dels rovers de Mart (NASA Open APIs). Els README concreten només APOD i NeoWs.

Patró d'accés: primera petició a l'API externa, resultat a Redis, i les següents des de cache; si l'API externa cau, es serveixen dades en cache ([[backend-hexagonal]], [[0005-redis-nomes-com-a-cache-lazy]]). Les respostes enregistrades es fan servir com a fixtures de test.

### APOD (implementat a TG-46; font canviada a TG-328)

- **Fonts externes** (`TG-328`): primer el **feed RSS** `https://science.nasa.gov/feed/apod-basic/` (`NASA_APOD_FEED_URL`) i, si falla o la data és de fa més de 30 dies, l'**API JSON** `GET https://api.nasa.gov/planetary/apod` (`NASA_APOD_API_URL`), amb `date` opcional. Les dues URL són opcionals, només https, i la clau va a la de l'API.
- **Clau:** `NASA_API_KEY` (`SecretStr`), enviada a la capçalera `X-Api-Key` i no a la URL, perquè httpx registra les URL als logs. En local val `DEMO_KEY`; en producció ve del secret de GitHub `NASA_API_KEY`.
- **Clients:** `NasaApodFeedClient` (`nasa_feed_client.py`) i `NasaApodClient` (`nasa_client.py`), tots dos a `app/infrastructure/apod/`, amb un `httpx.AsyncClient` compartit creat al `lifespan` ([[0017-injeccio-de-dependencies-i-services-singleton]]). Timeout de connexió de 3 s i total de 10 s; sense reintents.
- **Ordre de consulta:** [[redis]] (`cache:apod:<data>`, 24 h) → [[postgres]] (taula `apod`) → feed → API JSON. El que respon la NASA es desa a totes dues.
- **Respostes inservibles:** error HTTP, timeout, JSON invàlid, sense `url` o `media_type` diferent d'`image`/`video` es tracten igual que la NASA caiguda. Llavors es retorna la dada guardada; sense dada, 503 `APOD_UNAVAILABLE` ([[0018-errors-rfc-9457-amb-codis-estables]]).
- **Sense crides repetides:** una crida fallida no es repeteix durant 15 min, i el resultat d'avui abans que la NASA el publiqui es guarda 15 min. Així, amb la NASA caiguda o encara sense APOD d'avui, hi ha com a màxim 4 crides per hora i clau ([[redis]]).

- **En l'idioma de l'app** (TG-869, [[0052-traduccio-de-l-apod-amb-libretranslate]]): amb `lang=ca|es`, el títol i l'explicació es tradueixen amb LibreTranslate (`LibreTranslateClient`, `POST /translate`, `LIBRETRANSLATE_URL`) i l'APOD traduït es desa a [[redis]] (`cache:apod:<data>:<idioma>`, 30 dies). Si no es pot traduir, l'APOD arriba en anglès i no es desa res.

> [!warning] Farciment de la NASA
> Des que l'APOD es va traslladar a science.nasa.gov, l'API JSON respon amb el logotip de NASA Science i un text genèric en lloc de l'APOD, per a totes les dates (observat el 2026-10-21 i confirmat el 2026-10-25; sense data dona 500). L'URL de l'API no és la causa: segueix sent la documentada. Els dos clients el rebutgen (host `science.nasa.gov` i `nasa-logo` al camí) i no es desa mai. Si el farciment canvia de forma, s'ha d'actualitzar `_is_placeholder`.

> [!info] Feed RSS (TG-328)
> Font no documentada per la NASA, que pot canviar. Només porta els últims ~30 dies i ignora qualsevol filtre per data. La imatge és `apod:hdurl` (`apod:url` és la pàgina de l'article); la data és el dia UTC del `pubDate`; `explanation` i `copyright` venen en HTML i es passen a text pla, traient el prefix `Explanation:` i la cua `Tomorrow's picture:`. Només s'accepten imatges (extensió de `hdurl`): els vídeos es descarten. No s'ha verificat que l'API JSON torni contingut real per a dates de fa més de 30 dies.

## Esdeveniments astronòmics (TG-50)

Fonts i regles a [[0031-fonts-d-esdeveniments-sota-demanda]]. Implementat fins ara:

- **Launch Library 2:** `GET https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=100&mode=normal` (`LAUNCH_LIBRARY_URL`, opcional, només https), sense clau. Client `LaunchLibraryEventSource` a `app/infrastructure/events/launch_library.py`, amb un `httpx.AsyncClient` propi creat al `lifespan` (timeout de connexió de 3 s i de 10 s per operació, `EVENTS_CONNECT_TIMEOUT_SECONDS` i `EVENTS_TIMEOUT_SECONDS`); sense reintents.
- **Frescor:** marca `cache:events:launch_library_2` d'1 h a [[redis]]; si la crida falla, la marca dura 15 min i es serveixen els esdeveniments de [[postgres]]. La font no torna a cridar LL2 fins passada 1 h de la fallida (quota), però dins aquesta hora torna a donar `EVENT_SOURCE_UNAVAILABLE` (no una llista buida), perquè el servei no la marqui com a fresca (TG-737).
- **Quota:** no hi ha límit propi d'enviaments, ni de dispositius per usuari, ni *rate limit* (limitació assumida, fora d'abast; vegeu l'ADR). Un error de quota de FCM arriba com a error per token i es tracta com a transitori (el token es conserva).
- **Fixture:** `backend/tests/fixtures/launch_library_2_upcoming.json`, amb dos llançaments reals (10/11/2026, retallats als camps que es llegeixen) i dos d'incomplets.

- **USNO:** `GET https://aa.usno.navy.mil/api/eclipses/solar/year?year=<any>` per a l'any en curs i el següent, sense clau, amb el mateix client HTTP i timeouts que Launch Library 2. Client `UsnoSolarEclipseSource` (`usno.py`). Si falla un dels dos anys, falla la font. Fixtures: `usno_solar_eclipses_2026.json` i `_2027.json` (reals, 10/11/2026).
- **Skyfield i catàleg:** no criden cap servei extern; són càlculs i dades del repositori (vegeu [[0031-fonts-d-esdeveniments-sota-demanda]]).
- **Refresc des de la tasca dels recordatoris (TG-75):** `EventNotificationService.run()` crida `EventService.upcoming(7)`, el mateix servei amb el mateix cache de Redis i els mateixos TTL que les peticions HTTP. La tasca no precarrega les fonts pel seu compte: dispara el refresc sota demanda que una petició hauria fet, de manera que cap font (tampoc la quota d'una crida per hora de Launch Library 2) es crida més sovint ([[0040-recordatoris-d-esdeveniments-amb-el-planificador]]).

### Fitxa tècnica (TG-55)

Decisió a [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]].

- **USNO, circumstàncies locals:** `GET https://aa.usno.navy.mil/api/eclipses/solar/date?date=<data>&coords=<lat>,<lon>&height=0`, sense clau. Client `UsnoSolarEclipseLocal` (`usno_local.py`), amb 3 s de timeout de connexió i 10 s de timeout total. Les coordenades s'arrodoneixen a 1 decimal (uns 11 km) i el que es demana és el mateix que es desa. Cache a [[redis]] amb la clau `eclipse:local:<data>:<lat>:<lon>` durant 7 dies; una fallada deixa una marca de 60 s; una sola crida en vol per clau. Les respostes 400 que diuen que no hi ha eclipsi o que no és visible es desen com a resultat buit. Un token bucket agregat al procés limita les crides reals a 30 per minut amb ràfega de 5, independentment de la IP i de la query d'entrada; una resposta de cache no gasta quota. La durada que dona és la de l'eclipsi visible al lloc. Fixtures: `usno_solar_eclipse_local_2026-08-12.json`, `usno_solar_eclipse_local_total_2026-08-12.json` i `usno_solar_eclipse_local_no_eclipse.json`.
- **Launch Library 2, camps nous:** de la mateixa crida que els llançaments (cap quota nova) es desen el nom del coet, la primera família, el proveïdor, l'estat, el tipus de missió, l'òrbita i la plataforma, cada text limitat a 200 caràcters. Fixture: `launch_library_2_upcoming_technical.json`.
- **Taula 5 de la IMO:** les dades de radiant (AR/Dec en graus), velocitat d'entrada i índex de població de cada pluja surten de la taula 5 dels calendaris de la IMO de 2026 i 2027 ([cal2026](https://www.imo.net/files/meteor-shower/cal2026.pdf), [cal2027](https://www.imo.net/files/meteor-shower/cal2027.pdf)) i es copien a `meteor_showers.json`. Per afegir un any, copia la seva taula 5.
- **Skyfield:** càlcul lunar en lectura, sense xarxa, amb les efemèrides del repositori. La constel·lació del radiant s'ha derivat una vegada amb el mapa de constel·lacions de la IAU de Skyfield.
- **Explicacions:** `event_explanations.json`, curades i versionades; no es generen en execució.

## Asteroides propers (TG-54)

Decisió a [[0039-fonts-d-asteroides-propers-cad-i-sentry]]. NeoWs, que citaven els README, es descarta perquè no té el risc de Sentry.

- **CAD:** `GET https://ssd-api.jpl.nasa.gov/cad.api?date-min=now&date-max=+<dies>&dist-max=<ua>` (llista) o amb `des=<designació>` i `date-max=+3652` (detall, 10 anys), sense clau. Files de text a `data` en l'ordre de `fields`; una designació que no troba respon 400 amb un missatge que varia (`invalid designation`, `invalid character in designation`, `specified object was not found`).
- **Sentry:** `GET https://ssd-api.jpl.nasa.gov/sentry.api`, sense clau; tots els objectes amb risc en una crida.
- **Client:** `JplClient` (`app/infrastructure/asteroids/jpl_client.py`), ports `CloseApproachSource` i `ImpactRiskSource`. `JPL_API_URL` (opcional, només https), `JPL_CONNECT_TIMEOUT_SECONDS` (3) i `JPL_TIMEOUT_SECONDS` (10, tota la crida amb `asyncio.timeout`); sense reintents. El `lifespan` obre un `httpx.AsyncClient`, hi construeix el client (`app.state.jpl`) i un lock per font (`app.state.asteroids_approaches_lock` i `app.state.asteroids_risks_lock`). Una fila il·legible es descarta amb un avís; qualsevol 400 d'una consulta amb `des` és `ASTEROID_NOT_FOUND`, i qualsevol altra fallada, `ASTEROID_DATA_UNAVAILABLE`.
- **Cache i fallades:** `AsteroidService` (`app/application/asteroids/`) desa CAD 6 h i Sentry 24 h, amb una còpia de 7 dies que serveix si JPL falla; sense còpia de CAD, 503; sense Sentry, `impact_risk: null` (claus a [[redis]]).
- **Fixtures:** `backend/tests/fixtures/jpl_cad_upcoming.json`, `jpl_cad_apophis.json`, `jpl_cad_invalid_designation.json` i `jpl_sentry_summary.json` (els 5 primers objectes), respostes reals del 02/12/2026.

## Meteorologia i contaminació lumínica (TG-69)

Decisió a [[0037-fonts-de-meteorologia-i-contaminacio-luminica]]. La recomanació de zones (TG-71) combina aquestes dades amb la proximitat de PostGIS ([[postgres]]).

- **Open-Meteo:** `GET https://api.open-meteo.com/v1/forecast?latitude=<lat1,lat2,…>&longitude=<lon1,lon2,…>&hourly=cloud_cover&forecast_days=16&timezone=UTC` (`OPEN_METEO_URL`, opcional, només https), sense clau. Una sola crida per a totes les zones; la resposta és una llista (un objecte per a una sola zona). Client `OpenMeteoCloudForecastClient` (`app/infrastructure/observation_zones/open_meteo.py`), port `CloudForecastSource`. Timeout de connexió de 3 s i de 10 s per a tota la crida, amb `asyncio.timeout` perquè els de httpx són per fase (`OPEN_METEO_CONNECT_TIMEOUT_SECONDS`, `OPEN_METEO_TIMEOUT_SECONDS`); sense reintents. El `lifespan` obre un sol `httpx.AsyncClient`, hi construeix el client (`app.state.cloud_forecast_source`) i crea l'`asyncio.Lock` (`app.state.sky_conditions_lock`) amb què les peticions concurrents amb la cache buida fan una sola crida; `SkyConditionsServiceDep` (`dependencies.py`) en fa el service per petició ([[0017-injeccio-de-dependencies-i-services-singleton]]). Una hora sense `cloud_cover` es descarta; un error HTTP, un timeout, un cos que no és JSON, un nombre de previsions diferent del de zones, hores que no són UTC o una nuvolositat fora de 0–100 són `WEATHER_UNAVAILABLE`.
- **Cache i fallades:** `SkyConditionsService` (`app/application/observation_zones/`) desa cada previsió 1 h (com a molt fins a mitjanit UTC) i una còpia de 24 h; una previsió sense cap hora amb núvols és una fallada i no es desa; si Open-Meteo falla, serveix la còpia i no el torna a cridar en 15 min; sense cap previsió que cobreixi l'instant, 503 `WEATHER_UNAVAILABLE` (claus a [[redis]]).
- **Fixtures:** `backend/tests/fixtures/open_meteo_two_zones.json` (Montsec i Garraf) i `open_meteo_one_zone.json` (Montsec), respostes reals del 30/11/2026 amb un dia d'hores.
- **Contaminació lumínica:** no es consulta cap servei. Cada zona porta una classe de Bortle fixa a `zones.json`, llegida al visor públic de [lightpollutionmap.info](https://www.lightpollutionmap.info) (World Atlas 2015); la seva API demana una clau.

## Google Identity

El client inicia OAuth2 + PKCE amb Google; el backend valida el token de Google amb JWKS i emet una sessió pròpia (JWT) ([[0008-google-oauth2-pkce-jwks-i-sessio-propia]]).

## FCM

Notificacions push cap a l'app Android (TG-73). Decisió i alternatives a [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]. Les programades les dispara l'APScheduler de l'[[api]] (recordatoris d'esdeveniments, TG-75, [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]); el xat directe (TG-65) ja hi envia ([[chat]]). Els seguidors, els vots i la imatge del dia també (TG-864, [[0051-avisos-socials-i-de-la-imatge-del-dia]]).

- **Llibreria:** `firebase-admin` **7.7.0** (versió fixada a `backend/pyproject.toml`). Crida l'API HTTP v1 de FCM amb `messaging.send_each_async`, un missatge per token, en trossos de com a màxim 500 (el límit de FCM per lot). No s'usa Expo Push Service.
- **Adaptador:** `FirebasePushSender` (`app/infrastructure/push/firebase_sender.py`), darrere el port `PushSender`; una sola `firebase_admin.App` creada al `lifespan` ([[0017-injeccio-de-dependencies-i-services-singleton]]) i tancada a l'aturada.
- **Credencials:** `FCM_CREDENTIALS_JSON`, el JSON del compte de servei de Firebase **en una sola línia** (`SecretStr`: no surt a cap `repr`, log ni traça; només es desembolcalla en crear l'aplicació). En producció ve del secret de GitHub `FCM_CREDENTIALS_JSON` i el CD el renderitza al `.env`; mai es versiona. Sense credencials, o amb un JSON invàlid o que no és un compte de servei, el backend arrenca igualment amb `DisabledPushSender`, que no envia res (retorna `TRANSIENT_ERROR` per a cada token) i deixa **un sol avís** en arrencar.
- **Temps d'espera:** `FCM_TIMEOUT_SECONDS` (10 s per defecte, `asyncio.wait_for` a cada lot). **Sense reintents:** el push és best effort i el missatge següent ja ho torna a provar.
- **Quota:** FCM no publica una quota per defecte que ens afecti a aquesta escala; els errors de quota arriben com a error per token (`QuotaExceededError`) i es tracten com a transitoris. No hi ha límit propi d'enviaments ni de dispositius per usuari (fora d'abast; vegeu l'ADR).
- **Resultat per token:** enviat → `SENT`; `UNREGISTERED` o `INVALID_ARGUMENT` → `INVALID_TOKEN` (el token és mort i `PushService` el **purga**); qualsevol altre error per token (quota, servidor, credencials, `SENDER_ID_MISMATCH`) → `TRANSIENT_ERROR` (el token es conserva).
- **Si FCM cau:** una crida sencera que falla, caduca o trenca l'SDK llança `ExternalServiceError` amb el codi `PUSH_UNAVAILABLE` (503 a l'endpoint de prova d'admin). Al xat directe `FcmPushNotifier` l'atrapa i només deixa un avís al log: el missatge ja és desat i la push mai fa fallar l'enviament.
- **Seguretat als logs:** mai un token complet (s'hi posen els últims 6 caràcters) ni les credencials ni el text d'error de l'SDK, que podria citar el token.
- **Avís conegut:** `messaging.Message(token=…)` emet un `DeprecationWarning` a `firebase-admin` 7.7; caldrà migrar a `fid` més endavant (fora d'abast de TG-73).
- **Canal d'Android (TG-75):** si `PushNotification.android_channel_id` és present, `FirebasePushSender` el posa a `AndroidConfig(notification=AndroidNotification(channel_id=...))`; si no, el missatge no porta `android` i s'usa el canal per defecte de l'app. Els recordatoris fan servir `event-reminders`, que l'app crea amb el nom traduït ([[frontend#Recordatoris d'esdeveniments (TG-75)]]).
- **Cap xarxa en tests:** els tests injecten un `send_each` fals; mai es crida FCM de veritat.

## Equips d'altres grups

Spotwise (grup 21B): vegeu [[contracte-spotwise]]. El servei d'espais el consumeix `SpotwiseSpaceClient` (`app/infrastructure/meeting_points/`): HTTP, `Authorization: Token` (`SPOTWISE_API_TOKEN`), timeout de 5 s, sense reintents, cache de 5 min a [[redis]]; sense token, mock amb la resposta d'exemple ([[contracte-spotwise#Integració a Perseida (TG-352)]]).

## Enllaços

- [[visio-general]], [[arquitectura-fisica]], [[backend-hexagonal]]
- [[api]], [[redis]]
