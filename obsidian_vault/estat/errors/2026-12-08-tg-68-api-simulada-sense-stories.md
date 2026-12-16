---
titol: "TG-68: les API simulades dels tests no coneixien les publicacions de 24 h"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Part de frontend de TG-68 (08/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "MapScreen.reminder.test.tsx, EventSheet.subscription.test.tsx i EventSheet.test.tsx"
commit:
llico: cap
etiquetes: [error-testing]
---

# les API simulades dels tests no coneixien les publicacions de 24 h

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En posar la fila de fotos a la fitxa, tests antics fallaven amb dues alertes o amb anuncis que no esperaven. Un dels de `MapScreen.reminder` va passar en una execució i va fallar en la següent. A més, un test nou de la fila va fallar de manera intermitent.

## Causa

La fitxa fa una petició més i algunes API simulades no la responien (a la primera correcció només se'n va actualitzar una de quatre). El test intermitent buscava l'anell abans que s'hagués llegit què s'havia vist.

## Correcció

Totes les API simulades responen `/stories`, el test del calendari parteix de les fotos ja carregades i el test intermitent fa servir `findByRole`.

## Test de regressió

La suite sencera, dues vegades seguides en verd.

## Lliçó

Cap: en afegir una petició a una pantalla compartida, cal buscar totes les API simulades dels tests que la munten.
