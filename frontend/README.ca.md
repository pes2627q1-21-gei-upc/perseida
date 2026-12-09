# Perseida · Frontend

[English](README.md) | **Català** | [Español](README.es.md)

Proves end-to-end (TG-361): Playwright per al panell d'administració a cada PR (job `e2e-admin`, `pnpm e2e:admin`) i fluxos Maestro per a Android al workflow `e2e-mobile`. La [guia local E2E](../obsidian_vault/guies/proves-e2e.md) recull les ordres.

> 🚧 **En construcció.** El projecte és en fase d'incepció/primer sprint. L'estructura i les ordres següents descriuen l'estat **previst** segons la documentació del projecte i poden canviar.

App mòbil i panell d'administració de **Perseida**, una aplicació multiplataforma de divulgació, exploració i seguiment de fenòmens astronòmics, desenvolupada com a projecte de PES (UPC-FIB). Construïda amb **React Native + Expo** i TypeScript. Pensada per a Android i iOS; de moment només es desplega la versió **Android** (APK).

## Què ofereix l'app

- **Mapa** interactiu i **llistat** filtrable d'esdeveniments astronòmics actius i futurs; creació, subscripció i detall d'esdeveniments.
- **APOD**: imatge astronòmica del dia de la NASA.
- **Gamificació**: ràtxa diària, fites desbloquejables (compartibles), quiz diari d'astrofísica, minijoc d'astronomia per reptar amics.
- **Comunitat**: seguiment d'usuaris, sales de xat d'esdeveniment, xats 1-a-1 amb històric persistent, compartició i votació de fotografies, publicacions efímeres de 24 h.
- **Zones d'observació** recomanades segons meteorologia, contaminació lumínica i ubicació de l'esdeveniment.
- **Notificacions** (FCM) configurables per tipus, data i proximitat; **exportació al calendari** (`.ics`).
- **Mode offline**: cua SQLite local i cache de lectura, sincronitzades més tard (last-write-wins).
- **Multiidioma**: català, castellà i anglès (detecció de l'idioma del dispositiu + selector).
- **Panell d'administració** (SPA amb React Native Web): gestió i suspensió d'usuaris, supervisió d'esdeveniments publicats, mètriques d'ús, cua de revisió de denúncies. Accés per rol.
- Aspecte «Cel viu» (Frutiger Cosmo): temes clar, fosc i de posta que segueixen el cel, i un mode vermell nocturn per observar; modes: Clar, Fosc, Seguir sistema, Seguir Sol.

## Stack tecnològic

| Àmbit                | Tecnologia                                                                |
| -------------------- | ------------------------------------------------------------------------- |
| Framework            | React Native + **Expo**                                                   |
| Llenguatge           | TypeScript (`strict`), motor Hermes                                       |
| Estils               | Tailwind                                                                  |
| i18n                 | i18next                                                                   |
| Emmagatzematge local | SQLite (cua + cache offline)                                              |
| Autenticació         | Google OAuth2 + PKCE                                                      |
| Push                 | Firebase Cloud Messaging                                                  |
| Tipus d'API          | Generats a partir de l'esquema OpenAPI del backend (`openapi-typescript`; còpia de `/api/openapi.json` a `openapi/openapi.json`, i després `pnpm api:generate`) |
| Web d'administració  | React Native Web (bundle estàtic servit per nginx-proxy-manager)          |
| Dependències         | `pnpm`                                                                    |
| Qualitat             | ESLint (TS, React, React Hooks), Prettier, SonarQube Cloud                |
| Tests                | Jest + React Native Testing Library                                       |

## Arquitectura

```mermaid
flowchart LR
    subgraph Device[Dispositiu Android]
        UI[Pantalles i components]
        HOOKS[Hooks / lògica de presentació]
        SYNC[Mòdul de sincronització]
        SQL[(SQLite<br/>cua + cache)]
    end
    UI --> HOOKS --> SYNC
    SYNC <--> SQL
    SYNC -- HTTPS REST / WSS --> NPM[nginx-proxy-manager]
    NPM --> API[API del backend]
    GOOGLE[Google Identity] -- OAuth2 + PKCE --> UI
    FCM[Firebase Cloud Messaging] -- push --> UI
```

## Estructura prevista

```
frontend/
├── app/ o src/        # pantalles, components, hooks, serveis (Expo)
├── assets/
├── locales/           # traduccions ca / es / en
├── __mocks__/         # respostes simulades de l'API per als tests
├── app.json           # configuració d'Expo
├── package.json
└── tsconfig.json
```

## Autenticació i sessió (TG-43)

- **Emmagatzematge de tokens (`features/auth/tokenStorage.ts`)**: `saveTokens`, `getTokens`, `clearTokens`. Utilitza `expo-secure-store` a nativa (clauer/keystore) i `sessionStorage` a web (aïllat per pestanya, ADR-0008). Mai AsyncStorage.
- **Neteja de sessió (`features/auth/session.ts`)**: `clearSession()` esborra tant els tokens desats com la memòria cau en memòria de TanStack Query. Utilitzada per `useLogout` i per la renovació de token davant 401 `INVALID_SESSION`.
- **Renovació de sessió (`features/auth/api/refreshToken.ts`)**: `refreshSession()` renova els tokens mitjançant `POST /api/auth/refresh`. Serialitza les crides concurrents per garantir que els refresh tokens d'un sol ús no es cremin dues vegades.
- **Guard de ruta (`app/(app)/_layout.tsx`)**: Redirigeix usuaris sense sessió a `/login`; `/login` redirigeix usuaris autenticats cap a l'aplicació (`/(app)`).
- **Endpoints privats (`features/auth/api/authorized.ts`, TG-61)**: `withSession(request)` envia l'access token com a `Authorization: Bearer`. Davant un 401 renova la sessió un cop i ho torna a provar; si la renovació falla per una causa temporal (xarxa, 5xx) acaba en `SESSION_UNAVAILABLE` reintentable, no en sessió caducada. Sense sessió falla amb `INVALID_SESSION` sense cridar l'API (`authHeaders`).

## Quiz diari (TG-61)

Ruta `/(app)/quiz` (de moment, accés des de l'inici temporal). Codi a `src/features/quiz/`; contracte de l'API a `obsidian_vault/arquitectura/contracte-quiz.md`.

- **Dades:** `useQuizToday(lang)` demana `GET /api/quiz/today?lang=<idioma de l'app>`; `useAnswerQuiz(lang)` envia `POST /api/quiz/today/answer` i desa el resultat a la pregunta en memòria cau. Una entrada de cache per idioma. Amb la pantalla oberta, la pregunta es torna a demanar just després de mitjanit UTC, i en tornar l'app al primer pla un altre dia.
- **Pantalla:** la pregunta amb les 4 opcions (botons de ràdio) i un botó d'enviar desactivat fins que es tria una opció i ocupat mentre s'envia. Un cop resposta (o si ja ho estava), el resultat: si s'ha encertat, l'opció correcta i la triada amb paraules i icones, l'explicació i un enllaç a la font. A dalt, en tots els estats (pregunta, resultat, càrrega i error), la `TopBar` amb el títol i un botó «Torna», com al mapa i a l'APOD; torna enrere, o a l'inici si no hi ha on tornar.
- **Errors:** els de càrrega mostren un missatge traduït amb reintent si són transitoris. Si falla l'enviament, l'opció triada es conserva. Després de `QUIZ_EXPIRED` o `QUIZ_QUESTION_MISMATCH` es carrega la pregunta nova amb un avís; després de `QUIZ_ALREADY_ANSWERED`, el resultat. Si aquesta recàrrega falla, es mostra l'error amb reintent encara que hi hagi una pregunta anterior en memòria cau.

## Xat d'esdeveniment (TG-64)

Codi a `src/features/chat/`; el contracte REST i el protocol WebSocket són els del backend ([ADR-0030](../obsidian_vault/decisions/0030-protocol-websocket-i-revocacio-per-pub-sub.md), [ADR-0033](../obsidian_vault/decisions/0033-xat-per-esdeveniment-sala-missatge-i-flux.md)). Notes de disseny a `obsidian_vault/arquitectura/frontend.md`.

- **Connexió en temps real compartida (`src/shared/realtime/`):** un client WebSocket genèric sense lògica de xat (`socketClient.ts`) i el seu hook `useSocket`. Hi ha una sola connexió per procés, oberta pel primer consumidor i tancada per l'últim; s'autentica amb el primer frame, reconnecta amb espera exponencial i envia els frames del xat amb reintents. `shared/` mai importa de `features/` (ho fa complir una regla d'ESLint): la sessió s'injecta (`features/auth/socketAuth.ts`).
- **Funcionalitat de xat (`src/features/chat/`):**
  - `api/` i `hooks/useChat.ts`: `useRooms`, `useMySubscriptions` i `useRoomMessages(eventId)` (historial amb cursor opac, 50 per pàgina).
  - `hooks/useChatSocket.ts`: se subscriu a `chat:event:<eventId>` i envia missatges amb un `client_message_id` que es reutilitza en cada reintent.
  - `roomList.ts`: la llista de sales es construeix al client a partir de les subscripcions de la usuària i de les sales que retorna l'API.
  - `components/`: `ChatRoomsScreen` i `RoomListItem` (la llista) i les peces de la sala, `MessageBubble`, `MessageComposer` i `MessageList`, la pantalla `ChatRoomScreen` que les munta, i les dades pures a `chatCache.ts` i `chatItems.ts`.
- **Què hi ha avui:** la ruta de pestanya `/(app)/chat` mostra la llista de sales de xat dels esdeveniments als quals la usuària està subscrita, cadascuna amb el darrer missatge, i cada fila obre la sala (`router.push('/chat/<eventId>')`). La sala és `ChatRoomScreen`, a la ruta `src/app/(app)/chat/[eventId].tsx`: el cel, una barra de vidre amb el títol de l'esdeveniment, els missatges al damunt i el compositor sobre el teclat. La mou el hook `useRoomLive(eventId)` (obre la sala, carrega l'historial, afegeix el que arriba en viu i envia: un missatge és pendent fins que el servidor el confirma, i un de refusat es queda a la seva bombolla amb el motiu per reintentar-lo o descartar-lo). La barra de pestanyes s'amaga dins la sala (`useSegments()` a `(app)/_layout.tsx`). Un missatge confirmat dona un impacte hàptic lleuger i un enviament refusat una hàptica d'error, amb `expo-haptics` (fixada a 58.0.7); la hàptica mai llança, així que és un extra on la plataforma no en té (p. ex. el web).

**Provar-ho.** Arrenca la base de dades i la memòria cau amb `docker compose up -d db cache` a `infra/` i, a `backend/`, `uv run alembic upgrade head` i `uv run uvicorn app.main:app --reload` (detall a [`../backend/README.ca.md`](../backend/README.ca.md#xat-desdeveniment)). Arrenca l'app amb `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 pnpm web`. El teu `.env` pot apuntar a producció: aquesta variable el sobreescriu, de manera que les proves en local mai toquen producció. Inicia sessió, subscriu-te a un esdeveniment, obre la pestanya del xat i toca la seva sala.

## Executar i testejar

```bash
cd frontend                       # des de l'arrel del repositori
pnpm install --frozen-lockfile    # instal·la les dependències exactament com a pnpm-lock.yaml
pnpm expo start                   # arrenca el servidor de desenvolupament d'Expo (emulador Android / dispositiu; Expo Go ha de ser de l'SDK 58)
pnpm web                          # la mateixa app al navegador (React Native Web), servida sota /admin/ (p. ex. http://localhost:8081/admin/)
pnpm lint                         # ESLint + Prettier (també comprova el format)
pnpm typecheck                    # comprovació de tipus estricta (tsc --noEmit)
pnpm test                         # Jest (preset jest-expo)
pnpm test --coverage              # tests + informe de cobertura (coverage/lcov.info)
```

L'script de comprovació de tipus es diu `typecheck` i no `tsc`: `expo-doctor` (que EAS Build executa primer) avisa quan un script de `package.json` té el mateix nom que un binari de `node_modules/.bin`, i `tsc` és el binari de TypeScript. `pnpm tsc` continua funcionant perquè pnpm recorre al binari i dona el mateix resultat aquí (`expo/tsconfig.base` ja fixa `noEmit`), però fes servir `pnpm typecheck`, que és l'ordre documentada.

Releases: amb cada tag `vX.Y.Z` sobre `main`, GitHub Actions publica l'**APK** en una release de GitHub.

## Provar al mòbil (login amb Google)

El login amb Google **no** funciona a Expo Go (l'app mostra un missatge específic): necessita una build nativa amb package `app.perseida`. Hi ha dues maneres d'aconseguir-la:

- **EAS Build (recomanada).** L'organització d'Expo `perseida-fib-upc` compila l'APK al núvol. No necessita Android Studio i funciona a Windows.
- **Build local.** `pnpm expo run:android` necessita Android Studio i l'SDK d'Android. A Windows pot fallar al pas de C++ perquè algunes rutes superen els 260 caràcters (`ninja: error: manifest 'build.ninja' still dirty` o `mkdir(...)`), així que allà és preferible EAS.

### Preparació (una sola vegada, EAS Build)

1. Crea un compte a [expo.dev](https://expo.dev) **amb el mateix correu** al qual es va enviar la invitació.
2. Accepta la invitació a l'organització `perseida-fib-upc` (correu d'Expo). Les invitacions les envia un propietari de l'organització des d'expo.dev → `perseida-fib-upc` → *Settings* → *Members* → *Invite member*, amb el rol *Developer*, que pot compilar però no gestionar membres.
3. Inicia sessió des del terminal i comprova que veus l'organització:

   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest whoami      # ha de llistar perseida-fib-upc
   ```

### Compilar i instal·lar

```bash
cd frontend
npx eas-cli@latest build -p android --profile preview
```

1. El perfil `preview` és a `eas.json`: un APK instal·lable amb els valors públics `EXPO_PUBLIC_*` (backend de producció, client ids de Google, esquema `app.perseida`). En aquest fitxer no hi va cap secret.
2. Si el CLI avisa de canvis sense commitejar, comprova amb `git status` que són teus i continua.
3. Triga entre 10 i 20 minuts. En acabar imprimeix un enllaç; totes les builds són també a `https://expo.dev/accounts/perseida-fib-upc/projects/frontend/builds`.
4. Obre l'enllaç al mòbil, descarrega l'APK i permet que el navegador instal·li apps quan Android ho demani.

**No** executis `eas init` (el projecte ja està enllaçat amb `extra.eas.projectId` i `owner` a `app.json`; no els canviïs) i **no** generis un keystore nou si el CLI ho ofereix: el compartit viu a Expo, i un de nou té un altre SHA-1, de manera que el login amb Google deixaria de funcionar fins a registrar-lo de nou.

### Què necessiten Google i el backend

- **Google Cloud (ho fa un cop un administrador):** un client Android amb package `app.perseida`, el SHA-1 del keystore d'EAS (`npx eas-cli@latest credentials -p android` el mostra, de manera interactiva) i *Enable custom URI scheme* marcat. Els canvis poden trigar de 5 minuts a unes hores.
- **Backend de producció:** la seva variable `GOOGLE_CLIENT_IDS` ha d'incloure aquest client id i el CD l'ha d'haver desplegat.
- **App de Google en *Testing*:** només hi entren els usuaris de prova llistats fins que es publiqui la pantalla de consentiment.

### Si alguna cosa falla

| Símptoma | Causa probable |
|---|---|
| `whoami` no llista `perseida-fib-upc`, o la build diu que no tens accés | La invitació encara no està acceptada, o has fet servir un altre correu. |
| Google mostra `invalid_request`, `redirect_uri_mismatch` o client no vàlid | El SHA-1 o el package no estan registrats al client Android, o el canvi encara no s'ha propagat. |
| Google diu que l'app no està verificada o que no tens accés | L'app és a *Testing* i el teu compte no és usuari de prova. |
| L'app diu que el login amb Google no funciona a Expo Go | L'has oberta a Expo Go; instal·la l'APK. |
| El login arriba al backend però hi falla | El client id encara no és al `GOOGLE_CLIENT_IDS` de producció. |

## Notificacions push (TG-73)

Només Android. Després d'iniciar sessió, l'app demana el permís de notificacions, obté el token FCM del dispositiu (`expo-notifications`) i el registra a `POST /api/devices`; en tancar sessió envia el token a `POST /api/auth/logout` perquè el servidor deixi de notificar aquest dispositiu. Si el permís es denega o el dispositiu no té Google Play Services, una franja descartable n'explica el motiu i no es crida el backend. Si la persona activa el permís als ajustos del sistema i torna a l'app, es llegeix de nou i el dispositiu es registra a l'instant; sense FCM només es reintenta a l'arrencada següent. Tancar la franja és una decisió de la persona: en tancar sessió s'oblida. Detall: `obsidian_vault/arquitectura/frontend.md`.

- **No funciona a Expo Go**: cal una *build* de desenvolupament o l'APK.
- La *build* necessita el `google-services.json` de Firebase a `frontend/google-services.json` (`app.json` hi apunta; Git l'ignora, mai en facis commit). El workflow de l'APK de release l'escriu des del secret `GOOGLE_SERVICES_JSON_BASE64` (vegeu `infra/README.md`).

## Compilar l'APK de release en local

Cal JDK 17 i l'Android SDK. `android/` no es versiona: es regenera cada vegada.

```bash
export ANDROID_KEYSTORE_PATH=/ruta/a/perseida-release.keystore
export ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=perseida ANDROID_KEY_PASSWORD=...
export EXPO_PUBLIC_API_BASE_URL=https://perseida.duckdns.org:40431
pnpm exec expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

L'APK és a `android/app/build/outputs/apk/release/app-release.apk`. Sense `ANDROID_KEYSTORE_PATH` es signa amb la clau de debug. Per instal·lar l'app en un mòbil, consulta la [guia d'instal·lació](../obsidian_vault/guies/instal-lar-app-android.md).

## Traduccions (i18n)

L'app parla català (`ca`), castellà (`es`) i anglès (`en`). Arrenca en el primer d'aquests idiomes que el dispositiu tingui a la seva llista d'idiomes, i en català si no n'hi ha cap. Cap text s'escriu al codi: surt de `locales/<idioma>.json` mitjançant [i18next](https://www.i18next.com) (`src/shared/i18n`).

**Afegir un text**

1. Afegeix la mateixa clau a `locales/ca.json`, `locales/es.json` i `locales/en.json` (agrupada per funcionalitat, p. ex. `apod.retry`).
2. Fes-la servir al component: `const { t } = useTranslation();` i `t('apod.retry')`.
3. `pnpm test` falla si una clau existeix en un idioma i falta en un altre (`src/shared/i18n/locales.test.ts`).

**Afegir el text d'un codi d'error**: afegeix `errors.<CODE>` als tres fitxers i mostra'l amb `errorMessage(t, error.code, error.retryable)` (`src/shared/errors`). Un codi sense text mostra el missatge genèric, mai el `detail` del servidor.

**Afegir un idioma** (p. ex. `fr`)

1. Crea `locales/fr.json` amb exactament les mateixes claus que `ca.json`.
2. Afegeix-lo a `SUPPORTED_LANGUAGES` (`src/shared/i18n/detectLanguage.ts`) i a `resources` (`src/shared/i18n/index.ts`).
3. Afegeix-lo a `locales` a `src/shared/i18n/locales.test.ts`.

**Panell d'administració** (TG-95): el desplegable d'idioma és a la barra superior i funciona com el del perfil; el `lang` de la pàgina web segueix l'idioma actiu.

- *Afegir un text:* una clau `admin.<secció>.*` als tres fitxers i `t()`. `src/features/admin/adminTexts.test.ts` falla si un fitxer del panell (`src/app/(admin)`, `src/features/admin`, `src/features/reports`) escriu directament un text visible com a text JSX o prop de text (els literals dins d'expressions queden per a la review), o si una clau `admin.*` ja no s'usa.
- *Afegir una secció:* la seva entrada a `PANEL_SECTIONS` (`src/features/admin/panelSections.ts`), els seus textos `admin.<secció>.*` i un cas a `src/features/admin/adminLanguage.test.tsx` que canviï l'idioma amb la pantalla oberta. Si afegeix endpoints a `/api/admin`, regenera `openapi/openapi.json`: `src/shared/i18n/adminErrors.test.ts` falla si algun dels seus codis d'error no té el text `errors.<CODE>`.

## Integració contínua

El workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) executa el job `frontend` a cada pull request cap a `develop` o `main` i a cada push a `develop` o `main`. En una PR només s'executa si han canviat `frontend/**` o el propi workflow; si no, el job queda com a omès (*skipped*) i no bloqueja la PR. Un push nou a la mateixa PR cancel·la l'execució anterior.

Ordres exactes (des de `frontend/`, les mateixes que el workflow, cada una en un pas separat perquè es vegi quina falla):

```bash
cd frontend                       # des de l'arrel del repositori
pnpm install --frozen-lockfile    # falla si pnpm-lock.yaml no està al dia
pnpm audit --prod --audit-level=high  # dependències de producció (bloquejant a la CI)
pnpm lint                         # ESLint + Prettier
pnpm typecheck                    # comprovació de tipus estricta
pnpm test --coverage --ci         # Jest + informe de cobertura
```

- **Versions:** la CI fa servir Node 24.22.1 (fixat al workflow) i pnpm 12.15.0 (fixat a `packageManager` de `package.json`, que el workflow llegeix); fes servir les mateixes en local per reproduir un error. Per actualitzar pnpm: `pnpm self-update` (`pnpm add -g pnpm` es rebutja des de pnpm 11.10).
- **Cobertura:** l'informe es publica com a artefacte `frontend-coverage` (`lcov.info`). Per descarregar-lo: GitHub → pestanya **Actions** → l'execució → secció **Artifacts** al final de la pàgina de resum.
- **Requisits:** el job no necessita secrets ni serveis.
- **`pnpm audit`:** surt amb error si hi ha alguna vulnerabilitat alta o crítica a les dependències de producció, i a la CI bloqueja la PR (decisió de l'equip, 21/11/2026). Un risc acceptat va a `auditConfig.ignoreGhsas` de `pnpm-workspace.yaml`, amb fila a la taula de riscos de `obsidian_vault/convencions/seguretat.md`.

## Testing i qualitat

- Jest s'executa amb el preset `jest-expo` (`jest.config.js`) i hi ha un test de fum a `__tests__/`. React Native Testing Library ja s'usa per als hooks; els tests de components i els mocks de l'API arriben amb la US #83.
- Prioritat per als custom hooks i la lògica de presentació (estats de càrrega / error / llista buida, validació de formularis), components principals (targetes d'esdeveniment, pantalla APOD, ràtxa, formulari de denúncia, pantalles d'admin) i la comprovació que tots els textos de la UI tenen traducció en ca/es/en. El client de l'API se simula.
- El feedback de validació dels formularis ha d'aparèixer en < 100 ms sense crida a la xarxa.
- Codi nou de cada PR: cobertura ≥ 90 % i Quality Gate de SonarQube Cloud. Els components purament visuals queden exclosos de la cobertura.
- Els fluxos crítics tenen proves end-to-end automatitzades (TG-361): Playwright per al panell d'administració a cada PR (`pnpm e2e:admin`) i Maestro per a Android al workflow `e2e-mobile`. La resta de criteris d'acceptació dependents de la UI es verifiquen manualment a la branca release abans de cada sprint review.

## Convencions

- GitFlow amb branques `feature/*` des de `develop` (en una pila de PR apilades, des de la `feature/*` anterior); PR aprovada per una persona diferent de l'autora i amb CI en verd.
- Mateixes regles de TypeScript estricte i lint per a tot l'equip (fitxers de configuració versionats).
- El codi generat amb assistents d'IA passa exactament per la mateixa revisió i portes de qualitat.

## Relacionat

[Backend](../backend/README.ca.md) · [Infraestructura](../infra/README.ca.md) · [Obsidian vault](../obsidian_vault/README.ca.md)

## Equip

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
