---
titol: "TG-68: l'app tenia un text de STORY_NOT_FOUND diferent del catàleg"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Part de frontend de TG-68 (08/12/2026)"
fase: review
capa: frontend
regressio: "StoryViewer.test.tsx::has a text for a photo that no longer exists"
commit:
llico: cap
etiquetes: [error-testing]
---

# l'app tenia un text de STORY_NOT_FOUND diferent del catàleg

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

L'app deia «Aquesta foto ja no existeix.» i el catàleg tenia aprovat «Aquesta foto ja no està disponible.».

## Causa

L'agent va escriure el text sense consultar el catàleg de la skill `gestio-errors`.

## Correcció

Els tres idiomes fan servir els textos del catàleg.

## Test de regressió

El de la columna `regressio`.

## Lliçó

Cap de nova: la skill `gestio-errors` ja ho demana.
