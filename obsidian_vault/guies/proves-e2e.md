---
titol: "Executar les proves E2E"
tipus: guia
estat: esborrany
data: "2026-12-06"
us: ["TG-361"]
font: "Branques de treball de TG-361"
etiquetes: [guia, testing, e2e]
---

# Executar les proves E2E

> [!warning] Treball en curs
> Playwright (10 casos) s'ha verificat localment tres vegades seguides, però la CI de GitHub encara no s'ha executat. A Android, dos dels tres fluxos Maestro (`events` i `quiz-apod`) passen en un emulador; `chat` passa en versió abreujada en un Pixel 10 Pro després de corregir el teclat (vegeu [[2026-12-06-tg-361-composer-del-xat-tapat-pel-teclat-a-android]]), però el flux complet amb mode avió i el verificador d'historial encara no s'han vist passar. El workflow d'Android continua com a esborrany.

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
| `chat` | **Parcial**: la versió sense mode avió passa en un Pixel 10 Pro. El flux complet i `check_chat_history.py` (que exigeix també «TG361 offline») pendents d'una passada completa a l'emulador |

La build requereix `EXPO_PUBLIC_E2E_BUILD=true`. Aquesta build nativa omet Firebase, substitueix la URL sintètica de l'APOD amb una imatge empaquetada i **permet HTTP en clar** (l'API E2E és HTTP; sense això, una build release no arriba a l'API). L'API s'ha de fixar en compilar: `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8000` per a l'emulador.

L'APK es va compilar a Docker (Linux) perquè a Windows CMake i ninja no suporten les rutes de més de 260 caràcters de les dependències natives, encara que `LongPathsEnabled` estigui actiu. Per a cada flux: `docker compose -f infra/docker-compose.e2e.yml run --rm --no-deps seed` i `maestro test frontend/.maestro/<flux>.yaml`. El tallafoc de l'emulador (regles de `PERSEIDA_E2E`, vegeu el workflow esborrany) s'ha aplicat i comprovat: `10.0.2.2:8000` respon 200 i `1.1.1.1:443` és rebutjat.

Dos detalls dels fluxos: l'Agenda té una llista curta amb filtres alts i la barra de pestanyes tapa l'última fila, per això s'usen dos *swipes* explícits abans de tocar-la; després, per tornar a «Meves» cal fer *scroll* cap amunt fins a veure les pestanyes.

El workflow `.github/workflows/e2e-mobile.yml.draft` mostra els passos previstos de build, Metro, tallafoc, reset i artefactes; no s'ha activat perquè falta un run complet. Cal tenir en compte que compila `assembleDebug` i usa Metro, mentre que els resultats d'aquí són amb un APK release amb el bundle inclòs.

## Enllaços

- [[testing]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada]]
- [[2026-12-06-tg-361-e2e]]
