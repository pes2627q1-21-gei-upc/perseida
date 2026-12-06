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
> Playwright s'ha verificat localment, però la CI de GitHub encara no s'ha executat. El workflow nocturn/manual d'Android és un esborrany: encara cal compilar, instal·lar i executar els fluxos en un emulador.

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

Els tres fluxos Maestro (`events.yaml`, `chat.yaml`, `quiz-apod.yaml`) i el verificador paginat d'historial `check_chat_history.py` estan escrits. Els tests dels selectors passen, però no hi ha cap execució Maestro completa registrada.

La build requereix `EXPO_PUBLIC_E2E_BUILD=true`; aquesta build nativa omet Firebase i substitueix la URL sintètica exacta de l'APOD amb una imatge empaquetada. L'AVD temporal API 34 ha arrencat, ha pogut arribar al backend via `10.0.2.2` i ha rebutjat una connexió de prova a Internet. La build APK es va iniciar però no se'n va registrar el resultat. El workflow `.github/workflows/e2e-mobile.yml.draft` mostra els passos previstos de build, Metro, tallafoc, reset i artefactes; no s'ha activat perquè falta un run complet de validació.

## Enllaços

- [[testing]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada]]
- [[2026-12-06-tg-361-e2e]]
