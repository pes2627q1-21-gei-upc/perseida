---
titol: "TG-68: quatre errors de les publicacions de 24 h trobats a la revisió"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Part de frontend de TG-68 (08/12/2026)"
fase: review
capa: frontend
regressio: "EventSheet.test.tsx, StoryViewer.test.tsx i EventStories.test.tsx (casos d'Escape, accessible, esborrat d'una foto caducada i anuncis a iOS)"
commit:
llico: cap
etiquetes: [error-testing]
---

# quatre errors de les publicacions de 24 h trobats a la revisió

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb la suite en verd i la cobertura al 100 %:

1. Al web amb panell lateral, Escape sobre el visor tancava tota la fitxa.
2. La imatge del visor no la llegien VoiceOver ni TalkBack.
3. En esborrar una foto caducada, tot es tancava sense explicació.
4. Els errors de càrrega, pujada i esborrat no s'anunciaven a iOS.

## Causa

1. El panell escolta `keydown` i el `Modal` de React Native Web tanca al `keyup`.
2. `Image` necessita `accessible` o `alt`; `accessibilityLabel` sol no n'hi ha prou, i `getByLabelText` no ho comprova.
3. El visor depenia de la llista, que en recarregar ja no portava la foto.
4. `accessibilityRole="alert"` sol no es llegeix a iOS.

## Correcció

Els quatre punts, amb test abans del canvi.

## Test de regressió

Els de la columna `regressio`.

## Lliçó

Cap de nova: per als errors ja existeix `useAnnounceOnIos`, i els modals sobre el panell lateral queden documentats a [[frontend#Publicacions de 24 h (TG-68)]].
