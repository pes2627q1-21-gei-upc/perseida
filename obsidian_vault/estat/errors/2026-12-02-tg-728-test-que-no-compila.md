---
titol: "TG-728: el commit test: deixava una variable esborrada al beforeEach, i tsc fallava"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-728"]
font: "Sessió de TG-728 (02/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "`pnpm exec tsc --noEmit -p .`"
commit: "3708b67b"
llico: convencio
etiquetes: [error-testing]
---

# TG-728: el commit test: deixava una variable esborrada al beforeEach, i tsc fallava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un cop implementat el canvi, `tsc --noEmit` donava `Cannot find name 'mockWebViewMounts'` a `MapScreen.test.tsx`. Els tests passaven igualment: Jest transpila amb Babel i no comprova els tipus.

## Causa

En el commit `test:` es va esborrar el comptador de muntatges del WebView (només el feia servir la prova del viatge a la llista, que ja no té sentit), però en va quedar el reinici al `beforeEach`. Abans d'aquest commit només s'havien passat ESLint i Jest, no `tsc`. ESLint no ho va detectar perquè `no-undef` és desactivat per a TypeScript.

Al mateix moment, un `git rm` ja era a l'índex quan es va fer `git add` del test. Per això els esborrats van entrar al commit `test:`. Es va veure al `--cached --stat` i, com que encara no s'havia pujat res, es van refer els dos últims commits.

## Correcció

Es va treure la línia. Com que la branca encara no s'havia pujat, i arran de la review (amb la línia, el vermell de tota la suite de `MapScreen` era un `ReferenceError` i no el comportament nou), es van fusionar els dos commits `test:` en un de sol, `3708b67b`, abans del `feat:`.

## Test de regressió

`tsc --noEmit` a la CI i en local.

## Lliçó

Abans d'un commit `test:`, a més d'ESLint i Jest, executa `tsc --noEmit`: un test que no compila no és un vermell vàlid. I fes `git rm` dels fitxers de producció just abans del commit `feat:`, no mentre escrius els tests.
