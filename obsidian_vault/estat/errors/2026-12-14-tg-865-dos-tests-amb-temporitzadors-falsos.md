---
titol: "TG-865: la passada inicial de Stryker falla per dos tests seguits amb temporitzadors falsos"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-865", "TG-97"]
font: "CI de la PR #318, job frontend (dues execucions), i reproducció en local amb Stryker limitat a src/app/(app)/minigame"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/minigame/components/MinigameScreen.test.tsx::counts down from the seconds the server gave, not from the clock of the phone"
commit: "aa63abef"
llico: cap
etiquetes: [error-testing]
---

# La passada inicial de Stryker falla per dos tests seguits amb temporitzadors falsos

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm test` passa, però `pnpm test:mutation` s'atura abans de provar cap mutant: «Unable to find an element with role: button, name: Comença» al test del compte enrere de `MinigameScreen.test.tsx`. Falla a les dues execucions de la CI i també en local amb `npx stryker run --concurrency 1 --dryRunOnly --mutate "src/app/(app)/minigame/*.tsx"`.

## Causa

El test anterior del mateix fitxer fa servir `jest.useFakeTimers` i afecta el que ve després. Un comentari ja avisava que havia de ser l'últim, però la review de la PR #285 n'hi va afegir un altre a continuació. Era latent a `develop`: surt quan una PR toca un fitxer que aquest test cobreix, i TG-865 canvia una línia de `minigame/[challengeId].tsx`.

Buidar els temporitzadors pendents (`jest.runOnlyPendingTimers`) no n'hi ha prou: el test fallava de tant en tant amb `pnpm test`.

## Correcció

El test només necessita que el mòbil tingui una altra hora: ara fixa `Date.now` amb `jest.spyOn` i va abans del que falseja els temporitzadors, que torna a ser l'últim.

## Test de regressió

El mateix test: vuit execucions seguides en verd amb Jest i la passada inicial de Stryker correcta en local.

## Lliçó

Primera vegada que es registra. Si un test només depèn de l'hora, n'hi ha prou amb `Date.now`; els temporitzadors falsos es reserven per avançar el temps.
