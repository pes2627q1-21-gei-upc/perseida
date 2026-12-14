---
titol: "TG-97: Fallada intermitent del test del minijoc a CI"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-97"]
font: "Execucions de CI #49320478305 i #49321079701; reproducció local aïllada"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/minigame/components/MinigameScreen.test.tsx::counts down from the seconds the server gave, not from the clock of the phone"
commit: "6e11f210e"
llico: cap
etiquetes: [error-testing, tg-97, frontend]
---

# TG-97: Fallada intermitent del test del minijoc a CI

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El run de CI `49320478305` va fallar a `MinigameScreen.test.tsx`: no va trobar el botó «Comença» i va mostrar avisos de crides `act()` solapades. La fallada no es va reproduir en executar el test aïlladament; la suite completa de la CI següent va passar.

## Causa

No determinada. El fitxer és fora del diff de TG-867, i no hi ha evidència que el canvi del mapa hi influeixi.

## Correcció

No s'ha modificat codi aliè a TG-867. La verificació local aïllada i el run de CI posterior han passat.

## Test de regressió

`pnpm test -- src/features/minigame/components/MinigameScreen.test.tsx --runInBand -t 'counts down from the seconds the server gave'` passa localment; el run `49321079701` ha passat la fase completa de tests.

## Lliçó

Cap: incidència puntual no reproduïble; no s'ha ampliat l'abast de TG-867.
