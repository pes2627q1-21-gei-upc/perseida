---
titol: "TG-72: tests en vermell de StatefulGlassList amb errors que no es veien fins al verd"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-72"]
font: "Sortida de jest i de tsc en fer el verd de StatefulGlassList (30/11/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/ui/StatefulGlassList.test.tsx"
commit: "9e9c4d3c"
llico: cap
etiquetes: [error-testing, frontend, rntl]
---

# Quatre tests i el tipat del test en vermell eren incorrectes, i només es va veure en fer el verd

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En implementar `StatefulGlassList`, 4 tests fallaven amb `screen.UNSAFE_getByType is not a function` i `pnpm typecheck` donava 3 errors, tots al fitxer de test.

## Causa

Els tests en vermell fallaven per «mòdul inexistent»: no s'executava cap cas, així que els errors dins del test (l'API `UNSAFE_*`, que RNTL 14.1 no té, i un `as const` mal tipat) no es veien. El «vermell pel motiu correcte» només comprovava que el mòdul no hi era.

## Correcció

Els tests localitzen el `ScrollView` per `contentContainerStyle` (com `ZonesScreen.test.tsx`), els arrays de l'`it.each` es tipen explícitament i el component no es canvia.

## Test de regressió

`StatefulGlassList.test.tsx`: 28 tests en verd; tallar `bottomInset`, `topInset` o posar un `FlatList` dins del `ScrollView` en fa fallar entre 1 i 4.

## Lliçó

Proposada, encara no aplicada: a la fase en vermell, executar també `pnpm typecheck` sobre el fitxer de test, i comprovar que no s'hi fan servir APIs de RNTL que la versió instal·lada no té. S'hauria d'afegir a la skill `testing-tdd`; la persona decideix si es fa.
