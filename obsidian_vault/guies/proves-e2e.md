---
titol: "Executar les proves E2E"
tipus: guia
estat: esborrany
data: "2026-12-15"
us: ["TG-361", "TG-924"]
font: "Branques de treball de TG-361; TG-924 (Compose E2E amb media per a Android)"
etiquetes: [guia, testing, e2e]
---

# Executar les proves E2E

> [!warning] Treball en curs
> Playwright (10 casos) s'ha verificat localment tres vegades seguides i el job `e2e-admin` passa a la CI de les PR. A Android, els tres fluxos Maestro (`events`, `chat` i `quiz-apod`) passen en un emulador local, i el workflow `E2E mobile` els executa a GitHub (vegeu [[#Workflow de GitHub E2E mobile]]). Queda pendent la revisió d'una persona i el pas dels reviewers.

## Panell web

Calen Docker Compose, Python, Node i pnpm. Des de l'arrel del repositori, aixeca els serveis efímers:

```bash
docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
```

En un altre terminal, des de `frontend/`, instal·la les dependències i Chromium, exporta la web i serveix-la sota `/admin`:

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 pnpm exec expo export --platform web
python e2e/admin/serve-export.py
```

En un tercer terminal, des de `frontend/`, executa `pnpm e2e:admin`. Cada cas reinicia la base i Redis de l'entorn E2E; no s'han d'executar dues suites alhora contra el mateix Compose. Les captures, els vídeos i els traces de fallada es desen a `test-results/`; l'informe HTML és a `playwright-report/`.

En acabar, atura el servidor web i, des de l'arrel, elimina els contenidors i volums **de l'entorn E2E**:

```bash
docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans
```

El seed esborra dades: utilitza només els serveis efímers dedicats a E2E. No l'apuntis a dades de desenvolupament o producció. El login de prova està desactivat per defecte i no s'ha d'activar en producció. L'esdeveniment té un identificador estable i una data calculada a partir del dia UTC de la prova.

## Android

Els tres fluxos Maestro (`events.yaml`, `chat.yaml`, `quiz-apod.yaml`) i el verificador paginat d'historial `check_chat_history.py` estan escrits.

| Flux | Resultat local (emulador API 34, 320x640) |
|---|---|
| `events` | **Passa** (subscripció, «Meves» i tornar a «Totes») |
| `quiz-apod` | **Passa** |
| `chat` | **Passa** (en línia, mode avió, offline i reenviament); `check_chat_history.py` confirma un missatge en línia i un d'offline |

La build requereix `EXPO_PUBLIC_E2E_BUILD=true`. Aquesta build nativa omet Firebase, substitueix la URL sintètica de l'APOD amb una imatge empaquetada i **permet HTTP en clar** (l'API E2E és HTTP; sense això, una build release no arriba a l'API). L'API s'ha de fixar en compilar: `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8000` per a l'emulador.

L'APK es va compilar a Docker (Linux) perquè a Windows CMake i ninja no suporten les rutes de més de 260 caràcters de les dependències natives, encara que `LongPathsEnabled` estigui actiu. Per a cada flux: `docker compose -f infra/docker-compose.e2e.yml run --rm --no-deps seed` i `maestro test frontend/.maestro/<flux>.yaml`. El tallafoc de l'emulador (regles de `PERSEIDA_E2E`, a `infra/scripts/e2e-mobile-run.sh`) s'ha aplicat i comprovat: l'API a `10.0.2.2:8000` respon i `1.1.1.1:443` és rebutjat.

Les **proves de negatiu** (trencar un flux a propòsit i veure'l fallar) del panell estan fetes i documentades a [[2026-12-08-tg-361-review-de-l-stack-e2e#Proves de negatiu del panell]]; les de Maestro estan **pendents**.

### Executar els fluxos en local

Calen Docker Compose, Node 24, pnpm, JDK 17, l'SDK d'Android (plataforma 37, *build-tools* 37.0.0, NDK 27.1.12297006 i CMake 3.22.1), un emulador API 34 `google_apis` x86_64 i Maestro 2.12.1. És el mateix que fa el workflow; a Windows, compila l'APK en un entorn Linux (Docker o WSL) per les rutes llargues.

1. **Compila l'APK release** (des de l'arrel):
   ```bash
   cd frontend && pnpm install --frozen-lockfile
   export EXPO_PUBLIC_E2E_BUILD=true EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8000
   NODE_ENV=development pnpm exec expo prebuild --platform android --clean
   cd android && NODE_ENV=development ./gradlew --no-daemon assembleRelease -x lint -PreactNativeArchitectures=x86_64
   ```
   L'APK queda a `frontend/android/app/build/outputs/apk/release/app-release.apk`.
2. **Aixeca l'API aïllada** (des de l'arrel), abans de qualsevol seed:
   ```bash
   docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
   ```
3. **Arrenca l'emulador** i espera que `adb devices` el mostri.
4. **Tot seguit, com el workflow:** `bash infra/scripts/e2e-mobile-run.sh` (des de l'arrel; ajusta la pantalla, aplica i comprova el tallafoc, instal·la l'APK i executa els tres fluxos amb el seed de cada un). Amb un altre APK: `E2E_APK=<camí> bash infra/scripts/e2e-mobile-run.sh`.
5. **Un sol flux a mà:** `adb install -r <apk>`, `docker compose -f infra/docker-compose.e2e.yml run --rm --no-deps seed` i `maestro test frontend/.maestro/<flux>.yaml`. Després de `chat`, `python3 frontend/.maestro/check_chat_history.py`.
6. En acabar: `docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans`.

Dos detalls dels fluxos: l'Agenda té una llista curta amb filtres alts i la barra de pestanyes tapa l'última fila, per això s'usen dos *swipes* explícits abans de tocar-la; després, per tornar a «Meves» cal fer *scroll* cap amunt fins a veure les pestanyes.

### Fotos de publicacions al Pixel 10 Pro (TG-924)

El Compose E2E desa les imatges en el volum efímer `e2e_media`. El servei d'un sol ús `media-init` dona el volum buit a l'uid `1001` de l'API abans d'arrencar-la. El gateway el munta en només lectura i serveix `/media/...`; no fa servir `media_data` de producció. Aixequeu l'entorn a través del gateway:

```bash
docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway
bash infra/scripts/test-e2e-media.sh
```

La prova d'integració escriu un fitxer de control amb l'API uid `1001`, comprova que el gateway el serveix i confirma que el muntatge és només de lectura. El job `e2e-admin` l'executa a la CI després d'aixecar Compose.

Per provar un Pixel físic, compila un APK release E2E per a ARM64 (a Windows, fes-ho des de WSL o un entorn Linux per evitar les rutes natives llargues):

```bash
cd frontend
pnpm install --frozen-lockfile
export EXPO_PUBLIC_E2E_BUILD=true EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
NODE_ENV=development pnpm exec expo prebuild --platform android --clean
cd android
NODE_ENV=development ./gradlew --no-daemon assembleRelease -x lint -PreactNativeArchitectures=arm64-v8a
cd ../..
adb devices -l
adb reverse tcp:8000 tcp:8000
adb install -r frontend/android/app/build/outputs/apk/release/app-release.apk
```

La URL `127.0.0.1` és per a `adb reverse`: dins del Pixel apunta al port 8000 de l'ordinador. Obre l'app E2E i inicia sessió amb l'usuari de prova. Publica imatges sintètiques vertical, horitzontal i quadrada des de la galeria; comprova que es veuen al feed i als esdeveniments, mantenen orientació i proporció, caben a la targeta i no es retallen ni desborden. Tanca i torna a obrir les pantalles: les fotos han de continuar carregant-se des de `/media/`.

El límit vigent de l'API és 5 MiB per fitxer; recodifica la imatge a un costat màxim de 2.048 px i rebutja les imatges de més de 60 megapíxels abans de descodificar-les. No hi ha un límit independent de proporció. La targeta `PostItem` manté `resizeMode="contain"` i un màxim de 320 px d'alçada: inclou una foto sintètica molt vertical per comprovar que no desborda el feed.

Per comprovar el contrast sense fer servir dades de producció, publica primer amb el gateway aixecat i desa la publicació. Després desactiva temporalment només la ruta estàtica `/media/` d'`infra/e2e-nginx.conf`, mantenint el proxy de l'API actiu, i recrea el gateway. La publicació continua disponible però la petició de la foto falla; restaura la ruta i recrea el gateway: la mateixa foto ha de tornar a carregar sense republicar. Aturar tot el gateway també talla l'accés de l'app a l'API en aquest Compose.

Abans de tocar «No bloquejar-se amb càrrega», consulta i apunta el valor actual amb `adb shell settings get global stay_on_while_plugged_in`. Si cal activar-ho per la sessió, restaura aquest valor en un bloc `finally` encara que falli una comprovació. En PowerShell:

```powershell
$previousStayAwake = (adb shell settings get global stay_on_while_plugged_in).Trim()
try {
    adb shell settings put global stay_on_while_plugged_in 2
    # Executa aquí les comprovacions manuals.
} finally {
    adb shell settings put global stay_on_while_plugged_in $previousStayAwake
}
```

En acabar, elimina només els serveis i volums E2E:

```bash
docker compose -f infra/docker-compose.e2e.yml down --volumes --remove-orphans
```

## Workflow de GitHub E2E mobile

`.github/workflows/e2e-mobile.yml` executa els tres fluxos Maestro en un emulador d'un runner d'Ubuntu. S'activa de nit (02:00 UTC), a mà (`workflow_dispatch`, quan el fitxer és a la branca per defecte) i en una PR que toqui el workflow o `infra/scripts/e2e-mobile-run.sh`. El job de Playwright de l'admin (`e2e-admin`) no és aquí: corre a cada PR dins `ci.yml`.

**Què fa, per ordre:** instal·la dependències i els components de l'SDK d'Android de la build; `expo prebuild`; compila l'**APK release x86_64 amb el bundle de JavaScript dins** (el mateix artefacte verificat en local; no hi ha Metro); aixeca l'API aïllada amb Docker Compose; instal·la Maestro 2.12.1; habilita KVM; i arrenca l'emulador (API 34, `google_apis`, x86_64) amb `reactivecircus/android-emulator-runner`, que crida `infra/scripts/e2e-mobile-run.sh`.

**El script** (`infra/scripts/e2e-mobile-run.sh`, necessari perquè l'acció executa cada línia de `script:` per separat):

1. fixa la pantalla a 320x640 dp (els fluxos fan *swipes* per percentatges d'aquesta mida);
2. aplica el tallafoc `PERSEIDA_E2E` (l'emulador només pot parlar amb ell mateix i amb `10.0.2.2`) i **ho comprova abans de fiar-se de res**: l'API ha de respondre (amb reintents) i `1.1.1.1:443` ha de ser rebutjat;
3. per a cada flux: reinicia les dades amb el seed, grava la pantalla, executa `maestro test` i, després de `chat`, `check_chat_history.py`;
4. la neteja (registrada al principi) desactiva el mode avió, para la gravació i desa el `logcat`.

**Si falla:** el pas «Upload failure artifacts» puja `e2e-mobile-failure` amb els informes de Maestro (`~/.maestro/tests`, amb captures), els vídeos per flux i el `logcat`. Baixa'l de la pàgina del run a GitHub Actions.

**Decisions que cal conèixer:**

- El criteri 5 de TG-361 parla d'«APK de debug»: es cobreix amb un APK **release signat amb la clau de debug**, que és el que genera `expo prebuild`, no un build `assembleDebug`. Es compila **release**, no `assembleDebug` amb Metro: és el que s'ha provat i evita dependre d'un servidor de desenvolupament dins del run. La build E2E permet HTTP en clar només amb `EXPO_PUBLIC_E2E_BUILD=true`.
- La URL de l'API es fixa en compilar (`http://10.0.2.2:8000`).
- Es reinstal·len a la build els mateixos components de l'SDK que en local (`android-37.0`, `build-tools 37.0.0`, NDK `27.1.12297006`, CMake `3.22.1`); la imatge del runner no els garanteix.
- La concurrència cancela un run anterior de la mateixa branca.

**Resultats a GitHub (PR #259):**

| Run | Resultat |
|---|---|
| Primer run (script inicial) | Passa: aïllament verificat, els tres fluxos i l'historial del xat; uns 20 min |
| Repetició sense canviar res | **Falla** abans dels fluxos: carrera a la comprovació d'aïllament ([[2026-12-06-tg-361-comprovacio-d-aillament-de-l-emulador-amb-carrera]]) |
| Script corregit, tres passades seguides (mateix commit) | **Passen les tres**: aïllament verificat, els tres fluxos i l'historial del xat |
| Branca de prova que falla a propòsit (eliminada) | Falla com s'espera i **puja l'artefacte** `e2e-mobile-failure` |

Un sol run verd no prova estabilitat: la repetició que va fallar és el motiu pel qual es va repetir.

## Enllaços

- [[testing]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada]]
- [[2026-12-06-tg-361-e2e]]
