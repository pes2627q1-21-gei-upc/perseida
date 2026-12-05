---
titol: "TG-66: jest.requireMock no retornava la mateixa simulació que importa el codi"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66"]
font: "PR 2 de TG-66 (tasques #789 i #790), informe del subagent frontend, 04/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/offline/db.test.ts, outbox.test.ts, useConnectivity.test.tsx"
commit: "b864f483"
llico: cap
etiquetes: [error-testing]
---

# `jest.requireMock` no retornava la mateixa simulació que importa el codi

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Els tests nous de la base local, de la cua i de la connexió fallaven tot i que la implementació era correcta. El que el test manipulava amb `jest.requireMock('expo-sqlite')` o `jest.requireMock('expo-network')` no ho veia el codi de producció. `require(x) === jest.requireMock(x)` donava `false`.

## Causa

Els mocks manuals de `frontend/__mocks__/` (`expo-sqlite.js` i `expo-network.ts`) s'aplicaven automàticament. Sense un `jest.mock(...)` explícit, però, Jest feia servir dos registres de mòduls i tornava dues instàncies diferents. Els tests en vermell es van escriure sense poder-los provar amb cap implementació, i per això no es va veure fins al verd.

## Correcció

S'ha afegit `jest.mock('expo-sqlite'); jest.mock('expo-network');` a `frontend/jest.setup.js` (originalment `554cfad5`; després de partir la PR 2, és al commit `b864f483` de `feature/TG-66-2a-base`). No s'ha tocat cap test ni cap simulació.

## Test de regressió

Els tests de `src/shared/offline/` que fan servir `jest.requireMock` per controlar la xarxa i la base. Si es treu el `jest.mock`, tornen a fallar.

## Lliçó

És la primera vegada que passa, i no es canvia cap skill. Si es torna a repetir, cal afegir a `testing-tdd` (frontend) que, quan un test manipula un mock manual de `__mocks__` amb `jest.requireMock`, el mòdul ha de tenir un `jest.mock` explícit a `jest.setup.js` o al test.
