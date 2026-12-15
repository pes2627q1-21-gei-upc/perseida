---
titol: "TG-944: valors Spotwise invàlids a les dades sintètiques de prova"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "pnpm typecheck dins Docker durant el cicle TDD de TG-944"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/LocationField.test.tsx (les dades sintètiques passen el typecheck de MeetingPoint)"
commit:
llico: cap
etiquetes: [error-testing, frontend, spotwise, fixtures]
---

# TG-944: valors Spotwise invàlids a les dades sintètiques de prova

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El primer `pnpm typecheck` dins del contenidor Docker va fallar en validar els nous locals sintètics de `frontend/__mocks__/meetingPoints.ts`: `plugs: 'some'`, `type: 'bar'` i `silence_level: 'lively'` no pertanyen als enums de `MeetingPoint`.

## Causa

Els valors es van triar per descripció intuïtiva sense contrastar-los amb el contracte de tipus de Spotwise.

## Correcció

Es van substituir pels valors definits pel contracte: `plugs: 'few'`, `type: 'other'` i `silence_level: 'noisy'`.

## Test de regressió

`frontend/src/features/outings/components/LocationField.test.tsx`; `pnpm typecheck` valida els fixtures de `MeetingPoint` i la suite comprova que es mostren diverses recomanacions completes.

## Lliçó

Cap: cas puntual. Abans d'afegir fixtures d'un contracte tipat, comprovar els enums a la definició de `MeetingPoint`.
