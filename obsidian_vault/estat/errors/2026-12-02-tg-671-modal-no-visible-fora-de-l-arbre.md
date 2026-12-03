---
titol: "TG-671: el test esperava un Modal tancat amb visible=false, però sota Jest no és a l'arbre"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-671"]
font: "Sessió de TG-671 (02/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "`EventsScreen.test.tsx` › «Events tab: summary of an event from the list (TG-671)»"
commit: "d6a32422"
llico: convencio
etiquetes: [error-testing]
---

# TG-671: el test esperava un Modal tancat amb visible=false, però sota Jest no és a l'arbre

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un cop implementat el canvi, quatre tests de TG-671 continuaven en vermell amb `Unable to find an element with testID: event-sheet`: comprovaven que la fitxa estava tancada amb `getByTestId('event-sheet').props.visible === false`.

## Causa

Sota Jest, el `Modal` de React Native no renderitza res mentre `visible` és fals, així que la fitxa tancada no surt a l'arbre. Els tests de `MapScreen` (vegeu [[frontend]]) només miraven la fitxa oberta (`visible === true`) i el cas tancat no s'havia provat mai.

A més, se m'havia escapat un test de TG-53 (`keeps the rows themselves not pressable`) que contradeia la US: també fallava, i amb raó.

## Correcció

La fitxa tancada es comprova amb `queryByTestId('event-sheet')` i `toBeNull()`, i el test de TG-53 s'ha reescrit perquè digui que els detalls són un botó al costat de l'estrella. Tot va en un segon commit `test:`, separat del `feat:`.

## Test de regressió

El bloc «Events tab: summary of an event from the list (TG-671)» d'`EventsScreen.test.tsx`.

## Lliçó

Per saber si un `Modal` està tancat en un test de Jest, comprova que no hi és (`queryByTestId(...)` i `toBeNull()`), no la prop `visible`. Quan una US canvia un comportament, cerca a tots els tests els que l'afirmen (aquí, `not pressable`) abans del commit `test:`.
