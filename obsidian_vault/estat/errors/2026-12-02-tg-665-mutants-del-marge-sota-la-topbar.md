---
titol: "TG-665: sobrevivien mutants perquè cap test comprovava on comença el quiz sota la TopBar"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-665"]
font: "Stryker sobre els fitxers de la PR #219 (37,5 % a la primera passada); review d'AlexGa03 a la PR #219 (notes d'error que faltaven, 02/12/2026)"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/quiz/components/QuizScreen.test.tsx::below the bar, with a gap, once the bar reports its height"
commit: "b255e57f"
llico: cap
etiquetes: [error-testing, quiz, mutation-testing]
---

# TG-665: sobrevivien mutants perquè cap test comprovava on comença el quiz sota la TopBar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera passada de Stryker sobre `QuizScreen` va donar un 37,5 %, per sota del 70 % de [[testing]]. Sobrevivien els mutants del `paddingTop` del contingut (alçada de la barra, zona segura i separació) i del color de la capçalera del resultat.

## Causa

Els tests comprovaven que la `TopBar` existeix i que el botó «Torna» funciona, però no on comença el contingut sota la barra ni el color de la capçalera. Aquest codi s'hauria pogut canviar sense que cap test fallés.

## Correcció

Commit `b255e57f` (`test:`, en vermell): el contingut comença sota la barra amb la separació un cop la barra informa de la seva alçada, sota la zona segura mentre no ho fa, també al resultat, i la capçalera del resultat té el color del text. Commit `caabf057` (`feat:`): la columna del quiz té `testID` per poder-ho mesurar. Segona passada: 100 %.

## Test de regressió

`frontend/src/features/quiz/components/QuizScreen.test.tsx`: `below the bar, with a gap, once the bar reports its height`, `below the safe area while the bar has not reported it yet`, `the result too` i `#665 writes the header of the result in the colour of the text`.

## Lliçó

Cap: la convenció ja diu que el mutation testing es fa abans d'obrir la PR, i així es va fer. El que faltava era registrar-ho aquí.
