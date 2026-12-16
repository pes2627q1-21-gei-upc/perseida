# Perseida · Frontend

[English](README.md) | [Català](README.ca.md) | **Español**

Pruebas end-to-end (TG-361): Playwright para el panel de administración en cada PR (job `e2e-admin`, `pnpm e2e:admin`) y flujos Maestro para Android en el workflow `e2e-mobile`. La [guía local E2E](../obsidian_vault/guies/proves-e2e.md) recoge los comandos.

> 🚧 **En construcción.** El proyecto está en fase de inception/primer sprint. La estructura y los comandos siguientes describen el estado **previsto** según la documentación del proyecto y pueden cambiar.

App móvil y panel de administración de **Perseida**, una aplicación multiplataforma de divulgación, exploración y seguimiento de fenómenos astronómicos, desarrollada como proyecto de PES (UPC-FIB). Construida con **React Native + Expo** y TypeScript. Pensada para Android e iOS; de momento solo se despliega la versión **Android** (APK).

## Qué ofrece la app

- **Mapa** interactivo y **listado** filtrable de eventos astronómicos activos y futuros; creación, suscripción y detalle de eventos.
- **APOD**: imagen astronómica del día de la NASA.
- **Gamificación**: racha diaria, logros desbloqueables (compartibles), quiz diario de astrofísica, minijuego de astronomía para retar a amigos.
- **Comunidad**: seguimiento de usuarios, salas de chat de evento, chats 1-a-1 con histórico persistente, compartición y votación de fotografías, publicaciones efímeras de 24 h.
- **Zonas de observación** recomendadas según meteorología, contaminación lumínica y ubicación del evento.
- **Notificaciones** (FCM) configurables por tipo, fecha y proximidad; **exportación al calendario** (`.ics`).
- **Modo offline**: cola SQLite local y caché de lectura, sincronizadas más tarde (last-write-wins).
- **Multiidioma**: catalán, castellano e inglés (detección del idioma del dispositivo + selector).
- **Panel de administración** (SPA con React Native Web): gestión y suspensión de usuarios, supervisión de eventos publicados, métricas de uso, cola de revisión de denuncias. Acceso por rol.
- Aspecto «Cielo vivo» (Frutiger Cosmo): temas claro, oscuro y de atardecer que siguen el cielo, y un modo rojo nocturno para observar; modos: Claro, Oscuro, Seguir sistema, Seguir Sol.

## Stack tecnológico

| Ámbito                | Tecnología                                                                |
| --------------------- | ------------------------------------------------------------------------- |
| Framework             | React Native + **Expo**                                                   |
| Lenguaje              | TypeScript (`strict`), motor Hermes                                       |
| Estilos               | Tailwind                                                                  |
| i18n                  | i18next                                                                   |
| Almacenamiento local  | SQLite (cola + caché offline)                                             |
| Autenticación         | Google OAuth2 + PKCE                                                      |
| Push                  | Firebase Cloud Messaging                                                  |
| Tipos de API          | Generados a partir del esquema OpenAPI del backend (`openapi-typescript`; copia de `/api/openapi.json` en `openapi/openapi.json`, y luego `pnpm api:generate`) |
| Web de administración | React Native Web (bundle estático servido por nginx-proxy-manager)        |
| Dependencias          | `pnpm`                                                                    |
| Calidad               | ESLint (TS, React, React Hooks), Prettier, SonarQube Cloud                |
| Tests                 | Jest + React Native Testing Library                                       |

## Arquitectura

```mermaid
flowchart LR
    subgraph Device[Dispositivo Android]
        UI[Pantallas y componentes]
        HOOKS[Hooks / lógica de presentación]
        SYNC[Módulo de sincronización]
        SQL[(SQLite<br/>cola + caché)]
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
├── app/ o src/        # pantallas, componentes, hooks, servicios (Expo)
├── assets/
├── locales/           # traducciones ca / es / en
├── __mocks__/         # respuestas simuladas de la API para los tests
├── app.json           # configuración de Expo
├── package.json
└── tsconfig.json
```

## Autenticación y sesión (TG-43)

- **Almacenamiento de tokens (`features/auth/tokenStorage.ts`)**: `saveTokens`, `getTokens`, `clearTokens`. Utiliza `expo-secure-store` en nativo (llavero/keystore) y `sessionStorage` en web (aislado por pestaña, ADR-0008). Nunca AsyncStorage.
- **Limpieza de sesión (`features/auth/session.ts`)**: `clearSession()` borra tanto los tokens guardados como la caché en memoria de TanStack Query. Utilizada por `useLogout` y por la renovación de token ante 401 `INVALID_SESSION`.
- **Renovación de sesión (`features/auth/api/refreshToken.ts`)**: `refreshSession()` renueva los tokens mediante `POST /api/auth/refresh`. Serializa las llamadas concurrentes para garantizar que los refresh tokens de un solo uso no se gasten dos veces.
- **Guard de ruta (`app/(app)/_layout.tsx`)**: Redirige a usuarios sin sesión a `/login`; `/login` redirige a usuarios autenticados hacia la aplicación (`/(app)`).
- **Endpoints privados (`features/auth/api/authorized.ts`, TG-61)**: `withSession(request)` envía el access token como `Authorization: Bearer`. Ante un 401 renueva la sesión una vez y vuelve a intentarlo; si la renovación falla por una causa temporal (red, 5xx) acaba en `SESSION_UNAVAILABLE` reintentable, no en sesión caducada. Sin sesión falla con `INVALID_SESSION` sin llamar a la API (`authHeaders`).

## Quiz diario (TG-61)

Ruta `/(app)/quiz` (de momento, acceso desde el inicio temporal). Código en `src/features/quiz/`; contrato de la API en `obsidian_vault/arquitectura/contracte-quiz.md`.

- **Datos:** `useQuizToday(lang)` pide `GET /api/quiz/today?lang=<idioma de la app>`; `useAnswerQuiz(lang)` envía `POST /api/quiz/today/answer` y guarda el resultado en la pregunta en caché. Una entrada de caché por idioma. Con la pantalla abierta, la pregunta se vuelve a pedir justo después de medianoche UTC, y al volver la app al primer plano otro día.
- **Pantalla:** la pregunta con sus 4 opciones (botones de radio) y un botón de enviar desactivado hasta que se elige una opción y ocupado mientras se envía. Una vez respondida (o si ya lo estaba), el resultado: si se ha acertado, la opción correcta y la elegida con palabras e iconos, la explicación y un enlace a la fuente. Arriba, en todos los estados (pregunta, resultado, carga y error), la `TopBar` con el título y un botón «Volver», como en el mapa y el APOD; vuelve atrás, o al inicio si no hay adónde volver.
- **Errores:** los de carga muestran un mensaje traducido con reintento si son transitorios. Si falla el envío, la opción elegida se conserva. Tras `QUIZ_EXPIRED` o `QUIZ_QUESTION_MISMATCH` se carga la pregunta nueva con un aviso; tras `QUIZ_ALREADY_ANSWERED`, el resultado. Si esa recarga falla, se muestra el error con reintento aunque haya una pregunta anterior en caché.

## Chat de evento (TG-64)

Código en `src/features/chat/`; el contrato REST y el protocolo WebSocket son los del backend ([ADR-0030](../obsidian_vault/decisions/0030-protocol-websocket-i-revocacio-per-pub-sub.md), [ADR-0033](../obsidian_vault/decisions/0033-xat-per-esdeveniment-sala-missatge-i-flux.md)). Notas de diseño en `obsidian_vault/arquitectura/frontend.md`.

- **Conexión en tiempo real compartida (`src/shared/realtime/`):** un cliente WebSocket genérico sin lógica de chat (`socketClient.ts`) y su hook `useSocket`. Hay una sola conexión por proceso, abierta por el primer consumidor y cerrada por el último; se autentica con el primer frame, reconecta con espera exponencial y envía los frames del chat con reintentos. `shared/` nunca importa de `features/` (lo hace cumplir una regla de ESLint): la sesión se inyecta (`features/auth/socketAuth.ts`).
- **Funcionalidad de chat (`src/features/chat/`):**
  - `api/` y `hooks/useChat.ts`: `useRooms`, `useMySubscriptions` y `useRoomMessages(eventId)` (historial con cursor opaco, 50 por página).
  - `hooks/useChatSocket.ts`: se suscribe a `chat:event:<eventId>` y envía mensajes con un `client_message_id` que se reutiliza en cada reintento.
  - `roomList.ts`: la lista de salas se construye en el cliente a partir de las suscripciones de la usuaria y de las salas que devuelve la API.
  - `components/`: `ChatRoomsScreen` y `RoomListItem` (la lista) y las piezas de la sala, `MessageBubble`, `MessageComposer` y `MessageList`, la pantalla `ChatRoomScreen` que las monta, y los datos puros en `chatCache.ts` y `chatItems.ts`.
- **Qué hay hoy:** la ruta de pestaña `/(app)/chat` muestra la lista de salas de chat de los eventos a los que la usuaria está suscrita, cada una con su último mensaje, y cada fila abre la sala (`router.push('/chat/<eventId>')`). La sala es `ChatRoomScreen`, en la ruta `src/app/(app)/chat/[eventId].tsx`: el cielo, una barra de cristal con el título del evento, los mensajes encima y el compositor sobre el teclado. La mueve el hook `useRoomLive(eventId)` (abre la sala, carga el historial, añade lo que llega en vivo y envía: un mensaje está pendiente hasta que el servidor lo confirma, y uno rechazado se queda en su burbuja con el motivo para reintentarlo o descartarlo). La barra de pestañas se oculta dentro de la sala (`useSegments()` en `(app)/_layout.tsx`). Un mensaje confirmado da un impacto háptico ligero y un envío rechazado una háptica de error, con `expo-haptics` (fijada en 58.0.7); la háptica nunca lanza, así que es un extra donde la plataforma no la tiene (p. ej. la web).

**Probarlo.** Arranca la base de datos y la caché con `docker compose up -d db cache` en `infra/` y, en `backend/`, `uv run alembic upgrade head` y `uv run uvicorn app.main:app --reload` (detalle en [`../backend/README.es.md`](../backend/README.es.md#chat-de-evento)). Arranca la app con `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 pnpm web`. Tu `.env` puede apuntar a producción: esa variable lo sobrescribe, de modo que las pruebas en local nunca tocan producción. Inicia sesión, suscríbete a un evento, abre la pestaña del chat y toca su sala.

## Ejecutar y testear

```bash
cd frontend                       # desde la raíz del repositorio
pnpm install --frozen-lockfile    # instala las dependencias exactamente como en pnpm-lock.yaml
pnpm expo start                   # arranca el servidor de desarrollo de Expo (emulador Android / dispositivo; Expo Go debe ser del SDK 58)
pnpm web                          # la misma app en el navegador (React Native Web), servida bajo /admin/ (p. ej. http://localhost:8081/admin/)
pnpm lint                         # ESLint + Prettier (también comprueba el formato)
pnpm typecheck                    # comprobación de tipos estricta (tsc --noEmit)
pnpm test                         # Jest (preset jest-expo)
pnpm test --coverage              # tests + informe de cobertura (coverage/lcov.info)
```

El script de comprobación de tipos se llama `typecheck` y no `tsc`: `expo-doctor` (que EAS Build ejecuta primero) avisa cuando un script de `package.json` tiene el mismo nombre que un binario de `node_modules/.bin`, y `tsc` es el binario de TypeScript. `pnpm tsc` sigue funcionando porque pnpm recurre al binario y da el mismo resultado aquí (`expo/tsconfig.base` ya fija `noEmit`), pero usa `pnpm typecheck`, que es el comando documentado.

Releases: con cada tag `vX.Y.Z` sobre `main`, GitHub Actions publica el **APK** en una release de GitHub.

## Probar en el móvil (login con Google)

El login con Google **no** funciona en Expo Go (la app muestra un mensaje específico): necesita una build nativa con package `app.perseida`. Hay dos maneras de conseguirla:

- **EAS Build (recomendada).** La organización de Expo `perseida-fib-upc` compila el APK en la nube. No necesita Android Studio y funciona en Windows.
- **Build local.** `pnpm expo run:android` necesita Android Studio y el SDK de Android. En Windows puede fallar en el paso de C++ porque algunas rutas superan los 260 caracteres (`ninja: error: manifest 'build.ninja' still dirty` o `mkdir(...)`), así que allí es preferible EAS.

### Preparación (una sola vez, EAS Build)

1. Crea una cuenta en [expo.dev](https://expo.dev) **con el mismo email** al que se envió la invitación.
2. Acepta la invitación a la organización `perseida-fib-upc` (correo de Expo). Las invitaciones las envía un propietario de la organización desde expo.dev → `perseida-fib-upc` → *Settings* → *Members* → *Invite member*, con el rol *Developer*, que puede compilar pero no gestionar miembros.
3. Inicia sesión desde el terminal y comprueba que ves la organización:

   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest whoami      # debe listar perseida-fib-upc
   ```

### Compilar e instalar

```bash
cd frontend
npx eas-cli@latest build -p android --profile preview
```

1. El perfil `preview` está en `eas.json`: un APK instalable con los valores públicos `EXPO_PUBLIC_*` (backend de producción, client ids de Google, esquema `app.perseida`). En ese fichero no va ningún secreto.
2. Si el CLI avisa de cambios sin commitear, comprueba con `git status` que son tuyos y continúa.
3. Tarda entre 10 y 20 minutos. Al acabar imprime un enlace; todas las builds están también en `https://expo.dev/accounts/perseida-fib-upc/projects/frontend/builds`.
4. Abre el enlace en el móvil, descarga el APK y permite que el navegador instale apps cuando Android lo pida.

**No** ejecutes `eas init` (el proyecto ya está enlazado con `extra.eas.projectId` y `owner` en `app.json`; no los cambies) y **no** generes un keystore nuevo si el CLI lo ofrece: el compartido vive en Expo, y uno nuevo tiene otro SHA-1, con lo que el login con Google dejaría de funcionar hasta registrarlo de nuevo.

### Qué necesitan Google y el backend

- **Google Cloud (lo hace una vez un administrador):** un cliente Android con package `app.perseida`, el SHA-1 del keystore de EAS (`npx eas-cli@latest credentials -p android` lo muestra, de forma interactiva) y *Enable custom URI scheme* marcado. Los cambios pueden tardar de 5 minutos a unas horas.
- **Backend de producción:** su variable `GOOGLE_CLIENT_IDS` debe incluir ese client id y el CD debe haberla desplegado.
- **App de Google en *Testing*:** solo entran los usuarios de prueba listados hasta que se publique la pantalla de consentimiento.

### Si algo falla

| Síntoma | Causa probable |
|---|---|
| `whoami` no lista `perseida-fib-upc`, o la build dice que no tienes acceso | La invitación aún no está aceptada, o usaste otro email. |
| Google muestra `invalid_request`, `redirect_uri_mismatch` o cliente no válido | El SHA-1 o el package no están registrados en el cliente Android, o el cambio aún no se ha propagado. |
| Google dice que la app no está verificada o que no tienes acceso | La app está en *Testing* y tu cuenta no es usuario de prueba. |
| La app dice que el login con Google no funciona en Expo Go | La abriste en Expo Go; instala el APK. |
| El login llega al backend pero falla allí | El client id aún no está en el `GOOGLE_CLIENT_IDS` de producción. |

## Notificaciones push (TG-73)

Solo Android. Tras iniciar sesión, la app pide el permiso de notificaciones, obtiene el token FCM del dispositivo (`expo-notifications`) y lo registra en `POST /api/devices`; al cerrar sesión envía el token a `POST /api/auth/logout` para que el servidor deje de notificar ese dispositivo. Si el permiso se deniega o el dispositivo no tiene Google Play Services, una franja descartable explica el motivo y no se llama al backend. Si la persona activa el permiso en los ajustes del sistema y vuelve a la app, se lee de nuevo y el dispositivo se registra al instante; sin FCM solo se reintenta en el siguiente arranque. Cerrar la franja es una decisión de la persona: al cerrar sesión se olvida. Detalle: `obsidian_vault/arquitectura/frontend.md`.

- **No funciona en Expo Go**: hace falta una *build* de desarrollo o el APK.
- La *build* necesita el `google-services.json` de Firebase en `frontend/google-services.json` (`app.json` apunta a él; Git lo ignora, nunca hagas commit de él). El workflow del APK de release lo escribe desde el secret `GOOGLE_SERVICES_JSON_BASE64` (ver `infra/README.md`).

## Compilar el APK de release en local

Se necesita JDK 17 y el Android SDK. `android/` no se versiona: se regenera cada vez.

```bash
export ANDROID_KEYSTORE_PATH=/ruta/a/perseida-release.keystore
export ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=perseida ANDROID_KEY_PASSWORD=...
export EXPO_PUBLIC_API_BASE_URL=https://perseida.duckdns.org:40431
pnpm exec expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

El APK está en `android/app/build/outputs/apk/release/app-release.apk`. Sin `ANDROID_KEYSTORE_PATH` se firma con la clave de debug. Para instalar la app en un móvil, consulta la [guía de instalación](../obsidian_vault/guies/instal-lar-app-android.md).

## Traducciones (i18n)

La app habla catalán (`ca`), castellano (`es`) e inglés (`en`). Arranca en el primero de estos idiomas que el dispositivo tenga en su lista de idiomas, y en catalán si no hay ninguno. Ningún texto se escribe en el código: sale de `locales/<idioma>.json` mediante [i18next](https://www.i18next.com) (`src/shared/i18n`).

**Añadir un texto**

1. Añade la misma clave a `locales/ca.json`, `locales/es.json` y `locales/en.json` (agrupada por funcionalidad, p. ej. `apod.retry`).
2. Úsala en el componente: `const { t } = useTranslation();` y `t('apod.retry')`.
3. `pnpm test` falla si una clave existe en un idioma y falta en otro (`src/shared/i18n/locales.test.ts`).

**Añadir el texto de un código de error**: añade `errors.<CODE>` a los tres ficheros y muéstralo con `errorMessage(t, error.code, error.retryable)` (`src/shared/errors`). Un código sin texto muestra el mensaje genérico, nunca el `detail` del servidor.

**Añadir un idioma** (p. ej. `fr`)

1. Crea `locales/fr.json` con exactamente las mismas claves que `ca.json`.
2. Añádelo a `SUPPORTED_LANGUAGES` (`src/shared/i18n/detectLanguage.ts`) y a `resources` (`src/shared/i18n/index.ts`).
3. Añádelo a `locales` en `src/shared/i18n/locales.test.ts`.

**Panel de administración** (TG-95): el desplegable de idioma está en la barra superior y funciona como el del perfil; el `lang` de la página web sigue el idioma activo.

- *Añadir un texto:* una clave `admin.<sección>.*` en los tres ficheros y `t()`. `src/features/admin/adminTexts.test.ts` falla si un fichero del panel (`src/app/(admin)`, `src/features/admin`, `src/features/reports`) escribe directamente un texto visible como texto JSX o prop de texto (los literales dentro de expresiones quedan para la review), o si una clave `admin.*` ya no se usa.
- *Añadir una sección:* su entrada en `PANEL_SECTIONS` (`src/features/admin/panelSections.ts`), sus textos `admin.<sección>.*` y un caso en `src/features/admin/adminLanguage.test.tsx` que cambie el idioma con la pantalla abierta. Si añade endpoints en `/api/admin`, regenera `openapi/openapi.json`: `src/shared/i18n/adminErrors.test.ts` falla si alguno de sus códigos de error no tiene el texto `errors.<CODE>`.

## Integración continua

El workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) ejecuta el job `frontend` en cada pull request hacia `develop` o `main` y en cada push a `develop` o `main`. En una PR solo se ejecuta si han cambiado `frontend/**` o el propio workflow; si no, el job queda como omitido (*skipped*) y no bloquea la PR. Un push nuevo a la misma PR cancela la ejecución anterior.

Comandos exactos (desde `frontend/`, los mismos que el workflow, cada uno en un paso separado para que se vea cuál falla):

```bash
cd frontend                       # desde la raíz del repositorio
pnpm install --frozen-lockfile    # falla si pnpm-lock.yaml no está al día
pnpm audit --prod --audit-level=high  # dependencias de producción (bloqueante en la CI)
pnpm lint                         # ESLint + Prettier
pnpm typecheck                    # comprobación de tipos estricta
pnpm test --coverage --ci         # Jest + informe de cobertura
```

- **Versiones:** la CI usa Node 24.22.1 (fijado en el workflow) y pnpm 12.15.0 (fijado en `packageManager` de `package.json`, que el workflow lee); usa las mismas en local para reproducir un error. Para actualizar pnpm: `pnpm self-update` (`pnpm add -g pnpm` se rechaza desde pnpm 11.10).
- **Cobertura:** el informe se publica como artefacto `frontend-coverage` (`lcov.info`). Para descargarlo: GitHub → pestaña **Actions** → la ejecución → sección **Artifacts** al final de la página de resumen.
- **Requisitos:** el job no necesita secretos ni servicios.
- **`pnpm audit`:** sale con error si hay alguna vulnerabilidad alta o crítica en las dependencias de producción, y en la CI bloquea la PR (decisión del equipo, 21/11/2026). Un riesgo aceptado va a `auditConfig.ignoreGhsas` de `pnpm-workspace.yaml`, con fila en la tabla de riesgos de `obsidian_vault/convencions/seguretat.md`.

## Testing y calidad

- Jest se ejecuta con el preset `jest-expo` (`jest.config.js`) y hay un test de humo en `__tests__/`. React Native Testing Library ya se usa para los hooks; los tests de componentes y los mocks de la API llegan con la US #83.
- Prioridad para los custom hooks y la lógica de presentación (estados de carga / error / lista vacía, validación de formularios), componentes principales (tarjetas de evento, pantalla APOD, racha, formulario de denuncia, pantallas de admin) y la comprobación de que todos los textos de la UI tienen traducción en ca/es/en. El cliente de la API se simula.
- El feedback de validación de los formularios debe aparecer en < 100 ms sin llamada a red.
- Código nuevo de cada PR: cobertura ≥ 90 % y Quality Gate de SonarQube Cloud. Los componentes puramente visuales quedan excluidos de la cobertura.
- Los flujos críticos tienen pruebas end-to-end automatizadas (TG-361): Playwright para el panel de administración en cada PR (`pnpm e2e:admin`) y Maestro para Android en el workflow `e2e-mobile`. El resto de criterios de aceptación dependientes de la UI se verifican manualmente en la rama release antes de cada sprint review.

## Convenciones

- GitFlow con ramas `feature/*` desde `develop` (en una pila de PR apiladas, desde la `feature/*` anterior); PR aprobada por una persona distinta de la autora y con CI en verde.
- Mismas reglas de TypeScript estricto y lint para todo el equipo (ficheros de configuración versionados).
- El código generado con asistentes de IA pasa exactamente por la misma revisión y puertas de calidad.

## Relacionado

[Backend](../backend/README.es.md) · [Infraestructura](../infra/README.es.md) · [Obsidian vault](../obsidian_vault/README.es.md)

## Equipo

Manel Alaminos · Simona Duelt · Alex Garcia · Oriol Orbea · Javier Pascual · Raquel Rubio
