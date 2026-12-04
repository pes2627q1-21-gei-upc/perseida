---
titol: "TG-665: el test en vermell esperava l'encert amb un fixture de resposta incorrecta"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-665"]
font: "Commit 78657016 de feature/TG-665-tornada-del-quiz-a-dalt; review d'AlexGa03 a la PR #219 (notes d'error que faltaven, 02/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/quiz/components/QuizScreen.test.tsx::#665 goes back to the menu from the result with the back button of the top bar"
commit: "78657016"
llico: cap
etiquetes: [error-testing, quiz, fixtures]
---

# TG-665: el test en vermell esperava l'encert amb un fixture de resposta incorrecta

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Els tests nous de tornada des del resultat (`e60a1c42`) fallaven perquè no trobaven la capçalera «L'has encertada!», no perquè faltés el botó «Torna» a la `TopBar`. El vermell no era el previst.

## Causa

Suposició errònia sobre el fixture: `answeredQuestion` és una pregunta ja contestada amb la resposta **incorrecta**, i la capçalera del resultat és «No l'has encertada». El test esperava la capçalera d'un encert.

## Correcció

Commit `78657016` (`fix(test)`), abans del `feat:`: els dos tests esperen «No l'has encertada». Després, el vermell va ser el previst (no hi havia botó a dalt).

## Test de regressió

`frontend/src/features/quiz/components/QuizScreen.test.tsx`: `#665 goes back to the menu from the result with the back button of the top bar` i el cas sense historial.

## Lliçó

Cap: cas aïllat. Abans de fer servir un fixture compartit en un test nou, es mira què hi ha (aquí, el resultat). Si es repeteix, s'afegirà a `testing-tdd`.
