# Perseida · Frontend

**English** | [Català](README.ca.md) | [Español](README.es.md)

End-to-end tests (TG-361): Playwright for the admin panel on every PR (`e2e-admin` job, `pnpm e2e:admin`) and Maestro flows for Android in the `e2e-mobile` workflow. See the [local E2E guide](../obsidian_vault/guies/proves-e2e.md) for the commands.

> 🚧 **Under construction.** The project is in its inception/first-sprint phase. Structure and commands below describe the **planned** state defined in the project documentation and may change.

Mobile app and admin panel of **Perseida**, a multiplatform app for astronomy outreach, exploration and tracking of astronomical events, built as a PES project (UPC-FIB). Built with **React Native + Expo** and TypeScript. It is designed for Android and iOS; for now only the **Android** version (APK) is deployed.

## What the app offers

- Interactive **map** and filterable **list** of active and upcoming astronomical events; event creation, subscription and details.
- **APOD**: NASA Astronomy Picture of the Day.
- **Gamification**: daily streak, unlockable achievements (shareable), daily astrophysics quiz, astronomy minigame to challenge friends.
- **Community**: follow users, event chat rooms, 1-to-1 chats with persistent history, photo sharing and voting, 24 h ephemeral posts.
- **Observation zones** recommended from weather, light pollution and event location.
- **Notifications** (FCM) configurable by type, date and proximity; **calendar export** (`.ics`).
- **Offline mode**: local SQLite outbox and read cache, synchronized later (last-write-wins).
- **Multi-language**: Catalan, Spanish and English (device language detection + selector).
- **Admin panel** (SPA with React Native Web): user management and suspension, published-event supervision, usage metrics, report review queue. Access by role.
- "Living sky" look (Frutiger Cosmo): light, dark and sunset themes that follow the sky, plus a red night mode for stargazing; modes: Light, Dark, Follow system, Follow Sun.

## Tech stack

| Area          | Technology                                                       |
| ------------- | ---------------------------------------------------------------- |
| Framework     | React Native + **Expo**                                          |
| Language      | TypeScript (`strict`), Hermes engine                             |
| Styling       | Tailwind                                                         |
| i18n          | i18next                                                          |
| Local storage | SQLite (outbox + offline cache)                                  |
| Auth          | Google OAuth2 + PKCE                                             |
| Push          | Firebase Cloud Messaging                                         |
| API types     | Generated from the backend OpenAPI schema (`openapi-typescript`; copy of `/api/openapi.json` in `openapi/openapi.json`, then `pnpm api:generate`) |
| Admin web     | React Native Web (static bundle served by nginx-proxy-manager)   |
| Dependencies  | `pnpm`                                                           |
| Quality       | ESLint (TS, React, React Hooks), Prettier, SonarQube Cloud       |
| Tests         | Jest + React Native Testing Library                              |

## Architecture

```mermaid
flowchart LR
    subgraph Device[Android device]
        UI[Screens and components]
        HOOKS[Hooks / presentation logic]
        SYNC[Sync module]
        SQL[(SQLite<br/>outbox + cache)]
    end
    UI --> HOOKS --> SYNC
    SYNC <--> SQL
    SYNC -- HTTPS REST / WSS --> NPM[nginx-proxy-manager]
    NPM --> API[Backend API]
    GOOGLE[Google Identity] -- OAuth2 + PKCE --> UI
    FCM[Firebase Cloud Messaging] -- push --> UI
```

## Planned structure

```
frontend/
├── app/ or src/       # screens, components, hooks, services (Expo)
├── assets/
├── locales/           # ca / es / en translations
├── __mocks__/         # simulated API responses for tests
├── app.json           # Expo configuration
├── package.json
└── tsconfig.json
```

## Authentication and Session (TG-43)

- **Token Storage (`features/auth/tokenStorage.ts`)**: `saveTokens`, `getTokens`, `clearTokens`. Uses `expo-secure-store` on native (keychain/keystore) and `sessionStorage` on web (isolated per tab, ADR-0008). Never AsyncStorage.
- **Session Cleanup (`features/auth/session.ts`)**: `clearSession()` purges both stored tokens and the in-memory TanStack Query cache. Used by `useLogout` and by token renewal on 401 `INVALID_SESSION`.
- **Session Renewal (`features/auth/api/refreshToken.ts`)**: `refreshSession()` renews tokens via `POST /api/auth/refresh`. Serializes concurrent calls to ensure single-use refresh tokens are never burned.
- **Route Guard (`app/(app)/_layout.tsx`)**: Redirects unauthenticated users to `/login`; `/login` redirects authenticated users into the app (`/(app)`).
- **Private endpoints (`features/auth/api/authorized.ts`, TG-61)**: `withSession(request)` sends the access token as `Authorization: Bearer`. On a 401 it renews the session once and retries; if the renewal fails for a temporary reason (network, 5xx) it ends as a retryable `SESSION_UNAVAILABLE`, not as an expired session. Without a session it fails with `INVALID_SESSION` without calling the API (`authHeaders`).

## Daily quiz (TG-61)

Route `/(app)/quiz` (for now, linked from the temporary home). Code in `src/features/quiz/`; API contract in `obsidian_vault/arquitectura/contracte-quiz.md`.

- **Data:** `useQuizToday(lang)` asks for `GET /api/quiz/today?lang=<app language>`; `useAnswerQuiz(lang)` sends `POST /api/quiz/today/answer` and puts the result into the cached question. One cache entry per language. With the screen open, the question is asked again just after midnight UTC, and when the app comes back to the foreground on another day.
- **Screen:** the question with its 4 options (radio buttons) and a send button that stays disabled until an option is chosen and busy while sending. Once answered (or if it already was), the result: right or not, the right option and the chosen one in words and icons, the explanation and a link to the source. At the top, in every state (question, result, loading and error), the `TopBar` with the title and a "Back" button, as on the map and the APOD; it goes back, or home if there is nowhere to go back to.
- **Errors:** loading errors show a translated message with retry when transient. If sending fails, the chosen option stays. After `QUIZ_EXPIRED` or `QUIZ_QUESTION_MISMATCH` the new question is loaded with a notice; after `QUIZ_ALREADY_ANSWERED`, the result. If that reload fails, the error is shown with retry even if an older question is cached.

## Event chat (TG-64)

Code in `src/features/chat/`; the REST contract and the WebSocket protocol are the backend's ([ADR-0030](../obsidian_vault/decisions/0030-protocol-websocket-i-revocacio-per-pub-sub.md), [ADR-0033](../obsidian_vault/decisions/0033-xat-per-esdeveniment-sala-missatge-i-flux.md)). Design notes in `obsidian_vault/arquitectura/frontend.md`.

- **Shared real-time connection (`src/shared/realtime/`):** a generic WebSocket client with no chat logic (`socketClient.ts`) and its hook `useSocket`. One connection per process, opened by the first consumer and closed by the last; it authenticates with the first frame, reconnects with backoff and sends the frames of the chat with retries. `shared/` never imports from `features/` (an ESLint rule enforces it): the session is injected (`features/auth/socketAuth.ts`).
- **Chat feature (`src/features/chat/`):**
  - `api/` and `hooks/useChat.ts`: `useRooms`, `useMySubscriptions` and `useRoomMessages(eventId)` (history with an opaque cursor, 50 per page).
  - `hooks/useChatSocket.ts`: subscribes to `chat:event:<eventId>` and sends messages with a `client_message_id` that is reused in every retry.
  - `roomList.ts`: the room list is built on the client from the user's subscriptions plus the rooms returned by the API.
  - `components/`: `ChatRoomsScreen` and `RoomListItem` (the list) and the building blocks of the room, `MessageBubble`, `MessageComposer` and `MessageList`, the screen `ChatRoomScreen` that assembles them, and the pure data in `chatCache.ts` and `chatItems.ts`.
- **What exists today:** the tab route `/(app)/chat` shows the list of chat rooms of the events the user is subscribed to, each with its latest message, and each row opens the room (`router.push('/chat/<eventId>')`). The room is `ChatRoomScreen`, on the route `src/app/(app)/chat/[eventId].tsx`: the sky, a glass bar with the title of the event, the messages over it and the composer above the keyboard. It is driven by the hook `useRoomLive(eventId)` (opens the room, loads the history, adds what arrives live and sends: a message is pending until the server confirms it, and a refused one stays in its bubble with its reason to retry or discard). The tab bar is hidden inside the room (`useSegments()` in `(app)/_layout.tsx`). A confirmed message gives a light haptic impact and a refused send an error haptic, with `expo-haptics` (pinned 58.0.7); haptics never throw, so they are a bonus where the platform has none (e.g. the web).

**Try it.** Start the database and the cache with `docker compose up -d db cache` in `infra/`, then, in `backend/`, `uv run alembic upgrade head` and `uv run uvicorn app.main:app --reload` (details in [`../backend/README.md`](../backend/README.md#event-chat)). Start the app with `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 pnpm web`. Your `.env` may point to production: that variable overrides it, so local tests never hit production. Sign in, subscribe to an event, open the chat tab and tap its room.

## Run and test

```bash
cd frontend                       # from the repository root
pnpm install --frozen-lockfile    # install dependencies exactly as in pnpm-lock.yaml
pnpm expo start                   # start the Expo dev server (Android emulator / device; Expo Go must match SDK 58)
pnpm web                          # same app in the browser (React Native Web), served under /admin/ (e.g. http://localhost:8081/admin/)
pnpm lint                         # ESLint + Prettier (also checks formatting)
pnpm typecheck                    # strict type check (tsc --noEmit)
pnpm test                         # Jest (jest-expo preset)
pnpm test --coverage              # tests + coverage report (coverage/lcov.info)
```

The type-check script is called `typecheck`, not `tsc`: `expo-doctor` (which EAS Build runs first) warns when a `package.json` script has the same name as a binary in `node_modules/.bin`, and `tsc` is the TypeScript binary. Running `pnpm tsc` still works because pnpm falls back to the binary and gives the same result here (`expo/tsconfig.base` already sets `noEmit`), but use `pnpm typecheck`, which is the documented command.

Releases: on each `vX.Y.Z` tag on `main`, GitHub Actions publishes the **APK** as a GitHub release.

## Test on a phone (Google sign-in)

Google sign-in does **not** work in Expo Go (the app shows a specific message): it needs a native build with package `app.perseida`. There are two ways to get one:

- **EAS Build (recommended).** The Expo organisation `perseida-fib-upc` builds the APK in the cloud. It needs no Android Studio and works on Windows.
- **Local build.** `pnpm expo run:android` needs Android Studio and the Android SDK. On Windows it can fail in the C++ step because some paths exceed 260 characters (`ninja: error: manifest 'build.ninja' still dirty` or `mkdir(...)`), so prefer EAS there.

### One-time setup (EAS Build)

1. Create an account at [expo.dev](https://expo.dev) **with the same email** the invitation was sent to.
2. Accept the invitation to the organisation `perseida-fib-upc` (email from Expo). Invitations are sent by an organisation owner from expo.dev → `perseida-fib-upc` → *Settings* → *Members* → *Invite member*, with the *Developer* role, which can build but not manage members.
3. Sign in from the terminal and check that you see the organisation:

   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest whoami      # must list perseida-fib-upc
   ```

### Build and install

```bash
cd frontend
npx eas-cli@latest build -p android --profile preview
```

1. The profile `preview` is in `eas.json`: an installable APK with the public `EXPO_PUBLIC_*` values (production backend, Google client ids, `app.perseida` scheme). No secret goes in that file.
2. If the CLI warns about uncommitted changes, check with `git status` that they are yours and continue.
3. It takes 10-20 minutes. When it ends it prints a link; all builds are also at `https://expo.dev/accounts/perseida-fib-upc/projects/frontend/builds`.
4. Open the link on the phone, download the APK and allow the browser to install apps when Android asks.

Do **not** run `eas init` (the project is already linked through `extra.eas.projectId` and `owner` in `app.json`; do not change them) and do **not** generate a new keystore if the CLI offers it: the shared one lives in Expo, and a new one has another SHA-1, so Google sign-in stops working until it is registered again.

### What Google and the backend need

- **Google Cloud (an administrator does this once):** an Android client with package `app.perseida`, the SHA-1 of the EAS keystore (`npx eas-cli@latest credentials -p android` shows it, interactively) and *Enable custom URI scheme* ticked. Changes can take from 5 minutes to a few hours.
- **Production backend:** its `GOOGLE_CLIENT_IDS` variable must include that client id, and the CD must have deployed it.
- **Google app in *Testing*:** only the listed test users can sign in until the consent screen is published.

### If something fails

| Symptom | Likely cause |
|---|---|
| `whoami` does not list `perseida-fib-upc`, or the build says you have no access | The invitation is not accepted yet, or you used another email. |
| Google shows `invalid_request`, `redirect_uri_mismatch` or an invalid client | The SHA-1 or the package is not registered in the Android client, or the change has not propagated yet. |
| Google says the app is not verified or you have no access | The app is in *Testing* and your account is not a test user. |
| The app says Google sign-in does not work in Expo Go | You opened it in Expo Go; install the APK instead. |
| Sign-in reaches the backend but fails there | The client id is not in the production `GOOGLE_CLIENT_IDS` yet. |

## Push notifications (TG-73)

Android only. After sign-in the app asks for the notification permission, gets the FCM token of the device (`expo-notifications`) and registers it at `POST /api/devices`; on sign-out it sends the token to `POST /api/auth/logout` so the server stops notifying that device. If the permission is denied or the device has no Google Play services, a dismissible notice says why and the backend is not called. If the person turns the permission on in the system settings and comes back to the app, it is read again and the device registers at once; when FCM is unavailable it is only retried on the next launch. Closing the notice is a choice of the person: signing out forgets it. Details: `obsidian_vault/arquitectura/frontend.md`.

- **It does not work in Expo Go**: it needs a development build or the APK.
- The build needs the Firebase `google-services.json` at `frontend/google-services.json` (`app.json` points to it; Git ignores it, never commit it). The release APK workflow writes it from the `GOOGLE_SERVICES_JSON_BASE64` secret (see `infra/README.md`).

## Build the release APK locally

Requires JDK 17 and the Android SDK. `android/` is not versioned: it is regenerated every time.

```bash
export ANDROID_KEYSTORE_PATH=/path/to/perseida-release.keystore
export ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=perseida ANDROID_KEY_PASSWORD=...
export EXPO_PUBLIC_API_BASE_URL=https://perseida.duckdns.org:40431
pnpm exec expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

The APK is at `android/app/build/outputs/apk/release/app-release.apk`. Without `ANDROID_KEYSTORE_PATH` it is signed with the debug key. To install the app on a phone, see the [installation guide](../obsidian_vault/guies/instal-lar-app-android.md).

## Translations (i18n)

The app speaks Catalan (`ca`), Spanish (`es`) and English (`en`). It starts in the first of these that the device has in its language list, and in Catalan if none is. No text is written in the code: it comes from `locales/<language>.json` through [i18next](https://www.i18next.com) (`src/shared/i18n`).

**Add a text**

1. Add the same key to `locales/ca.json`, `locales/es.json` and `locales/en.json` (grouped by feature, e.g. `apod.retry`).
2. Use it in the component: `const { t } = useTranslation();` and `t('apod.retry')`.
3. `pnpm test` fails if a key exists in one language and not in another (`src/shared/i18n/locales.test.ts`).

**Add a text for an error code**: add `errors.<CODE>` to the three files and show it with `errorMessage(t, error.code, error.retryable)` (`src/shared/errors`). A code without text shows the generic message, never the server `detail`.

**Add a language** (e.g. `fr`)

1. Create `locales/fr.json` with exactly the same keys as `ca.json`.
2. Add it to `SUPPORTED_LANGUAGES` (`src/shared/i18n/detectLanguage.ts`) and to `resources` (`src/shared/i18n/index.ts`).
3. Add it to `locales` in `src/shared/i18n/locales.test.ts`.

**Admin panel** (TG-95): the language dropdown is in the top bar and works like the one in the profile; the web page `lang` follows the active language.

- *Add a text:* a key `admin.<section>.*` in the three files and `t()`. `src/features/admin/adminTexts.test.ts` fails if a panel file (`src/app/(admin)`, `src/features/admin`, `src/features/reports`) writes a visible text directly as a JSX text or a text prop (literals inside expressions are left to the review), or if an `admin.*` key is no longer used.
- *Add a section:* its entry in `PANEL_SECTIONS` (`src/features/admin/panelSections.ts`), its `admin.<section>.*` texts and a case in `src/features/admin/adminLanguage.test.tsx` that changes the language with the screen open. If it adds `/api/admin` endpoints, regenerate `openapi/openapi.json`: `src/shared/i18n/adminErrors.test.ts` fails if any of their error codes has no `errors.<CODE>` text.

## Continuous integration

The [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) workflow runs the `frontend` job on every pull request to `develop` or `main` and on every push to `develop` or `main`. In a PR it only runs if `frontend/**` or the workflow itself changed; otherwise the job shows as *skipped* and does not block the PR. A new push to the same PR cancels the previous run.

Exact commands (from `frontend/`, the same ones as the workflow, each one a separate step so you can see which fails):

```bash
cd frontend                       # from the repository root
pnpm install --frozen-lockfile    # fails if pnpm-lock.yaml is out of date
pnpm audit --prod --audit-level=high  # production dependencies (blocking in CI)
pnpm lint                         # ESLint + Prettier
pnpm typecheck                    # strict type check
pnpm test --coverage --ci         # Jest + coverage report
```

- **Versions:** the CI uses Node 24.22.1 (pinned in the workflow) and pnpm 12.15.0 (pinned in `packageManager` in `package.json`, which the workflow reads); use the same locally to reproduce a failure. To update pnpm run `pnpm self-update` (`pnpm add -g pnpm` is rejected since pnpm 11.10).
- **Coverage:** the report is published as the `frontend-coverage` artifact (`lcov.info`). To download it: GitHub → **Actions** tab → the run → **Artifacts** section at the bottom of the summary page.
- **Requirements:** the job needs no secrets and no services.
- **`pnpm audit`:** exits with an error if a production dependency has a high or critical vulnerability, and in CI it blocks the PR (team decision, 21/11/2026). An accepted risk goes in `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`, with a row in the risk table of `obsidian_vault/convencions/seguretat.md`.

## Testing and quality

- Jest runs with the `jest-expo` preset (`jest.config.js`) and there is a smoke test in `__tests__/`. React Native Testing Library is already used for hooks; the component tests and API mocks arrive with US #83.
- Priority on custom hooks and presentation logic (loading / error / empty states, form validation), main components (event cards, APOD screen, streak, report form, admin screens) and checking that every UI text has ca/es/en translation. The API client is mocked.
- Form validation feedback must appear in < 100 ms without a network call.
- New code of each PR: coverage ≥ 90 % and SonarQube Cloud Quality Gate. Purely visual components are excluded from coverage.
- Critical flows are covered by automated end-to-end tests (TG-361): Playwright for the admin panel on every PR (`pnpm e2e:admin`) and Maestro for Android in the `e2e-mobile` workflow. The rest of the UI-dependent acceptance criteria are checked manually on the release branch before each sprint review.

## Conventions

- GitFlow with `feature/*` branches from `develop` (in a stack of PRs, from the previous `feature/*`); PR approved by someone other than the author, with passing CI.
- Same strict TypeScript and lint rules for the whole team (versioned config files).
- Code generated with AI assistants goes through exactly the same review and quality gates.

## Related

[Backend](../backend/README.md) · [Infrastructure](../infra/README.md) · [Obsidian vault](../obsidian_vault/README.md)

## Team

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
