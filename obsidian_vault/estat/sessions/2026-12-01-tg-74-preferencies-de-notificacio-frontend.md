---
titol: "Sessió 2026-12-01: preferències de notificació, frontend (TG-74)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-74"]
font: "TG-74 (tasques TG-676, TG-677 i TG-678); branca feature/TG-74-preferencies-frontend, apilada sobre feature/TG-74-preferencies-backend (PR #189)"
etiquetes: [sessio, notificacions, frontend]
---

# Sessió 2026-12-01 · Preferències de notificació, frontend

## Objectiu

Portar el frontend de TG-74: capa de dades (TG-676), pantalla `/notification-preferences` amb el botó al Perfil (TG-677) i bloc de proximitat (TG-678). El backend és a la PR #189.

## Què s'ha fet

- **TG-676:** client de l'API, hooks de TanStack Query i funcions pures de l'esborrany a `features/notifications`.
- **TG-677:** pantalla amb interruptors per categoria, antelacions i estats de càrrega, error i desat; ruta oculta; botó «Notificacions» al Perfil; textos en ca/es/en.
- **TG-678:** `ProximityField` amb la ubicació actual, radi de 50/100/500 km i permís denegat; `useDeviceLocation` mogut a `src/shared/location/`.
- Les tres tasques van en una sola PR (decisió de la persona), amb `test:` abans de `feat:` per tasca.

## Decisions preses

- Una sola PR per a les tres tasques; el recompte real de mutants es mira abans d'obrir-la.
- `useDeviceLocation` va a `shared` perquè ja el fan servir tres features.
- Radi per defecte de 100 km; `GelChip` guanya la prop opcional `disabled`.
- Als tests, el `radiogroup` de `GelSegmented` es comprova amb `getByLabelText(...).props.accessibilityRole`, perquè RNTL 14 no veu per rol el contenidor (no és `accessible`); no es toca el component compartit.

## Errors trobats

- [[2026-12-01-tg-74-tests-en-vermell-sense-await-rntl-14]]: tests en vermell sense `await`, amagats pel «mòdul inexistent».

## Canvis al vault

- [[frontend]]: secció «Preferències de notificació (TG-74)».
- Nota d'error d'aquesta sessió.

## Review de la PR #195 (2026-12-02)

- **Textos dels codis d'error:** s'afegeixen a `locales/{ca,es,en}.json` els textos dels cinc codis `NOTIFICATION_PREFERENCE_*` del domini, amb el test en vermell abans (`notificationsLocales.test.ts`).
- **«Desa» amb categories i cap antelació:** el botó queda desactivat i surt la pista `notifications.noLeadTimesHint`; abans es podia prémer i l'API tornava un 422.

> [!warning] Excepció a TDD (ADR-0028)
> La prop `disabled` de `GelChip` va entrar al commit `feat:` 19f0a1ed i el seu test no va arribar fins al commit `test:` posterior 09aa4010. No es reescriu l'historial de la PR, que ja és publicada; queda anotat aquí, tal com va demanar la review.

## Pendent

- El catàleg de codis de la skill `gestio-errors` (`references/cataleg-codis.md`) no té els cinc codis `NOTIFICATION_PREFERENCE_*`; és feina del backend (PR #189) i va en una tasca a part.

- Pujar la branca, obrir la PR i la revisió d'una altra persona; CI i SonarQube.
- Comprovar el recompte real de mutants (`pnpm test:mutation`).
- Les subtasques de Taiga (#676, #677, #678) es tanquen a mà.
