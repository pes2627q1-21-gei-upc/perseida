---
titol: "TG-74: tests de la pantalla en vermell sense `await` (RNTL 14 és asíncron)"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-74"]
font: "Sessió de TG-74 frontend (01/12/2026), tasca TG-677"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/notifications/components/NotificationPreferencesScreen.test.tsx"
commit: "be8ab216"
llico: convencio
etiquetes: [error-testing]
---

# TG-74: tests de la pantalla en vermell sense `await` (RNTL 14 és asíncron)

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Els tests de `NotificationPreferencesScreen` i `NotificationPreferencesStatus` (25 tests) fallaven amb «`render` function has not been called» un cop escrit el codi.

## Causa

Es van escriure amb l'API síncrona de React Native Testing Library; a la versió 14.1.0 `render` i `fireEvent` són asíncrons. En la fase en vermell els tests ja fallaven per «mòdul inexistent», i això va amagar el defecte: es va comprovar que fallaven, no que fallaven pel motiu correcte. Mateixa causa que [[2026-11-30-tg-73-test-del-hook-sense-await-de-l-unmount]]. A més, un test amb `jest.useFakeTimers()` no restaurava els temporitzadors i deixava estat brut als següents.

## Correcció

`await` a `render`, `fireEvent` i `act`, tots els `it` asíncrons, i `try/finally` amb `jest.useRealTimers()` (`be8ab216`). Cap asserció afeblida.

## Test de regressió

`frontend/src/features/notifications/components/NotificationPreferencesScreen.test.tsx`.

## Lliçó

Segona vegada amb la mateixa causa (després de TG-73): als encàrrecs de `qa-tester` per al frontend s'avisa explícitament que a RNTL 14 tot és asíncron, i el roig només es dona per bo si el motiu de la fallada és el previst, no només «mòdul inexistent». Pendent de passar-ho a la skill `testing-tdd`.
