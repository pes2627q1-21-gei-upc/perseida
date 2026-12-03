---
titol: "TG-75: després d'un refetch fallit, el recordatori no s'obria si les llistes es refrescaven soles"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #209 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::opens the sheet when a failed revalidation is followed by the lists refreshing with the event"
commit: "3fe28313"
llico: cap
etiquetes: [error-testing]
---

# TG-75: després d'un refetch fallit, el recordatori no s'obria si les llistes es refrescaven soles

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Quan el refresc de revalidació fallava i després les llistes es tornaven a carregar soles amb l'esdeveniment, la fitxa no s'obria i `eventId` quedava enganxat a la ruta.

## Causa

El paràmetre ja constava com a tractat (`handledParamId`) i l'efecte no el reavaluava; l'estat d'error continuava pendent.

## Correcció

L'efecte considera un cas especial l'error pendent: si l'esdeveniment ja és entre els carregats, s'obre igualment i es neteja el paràmetre (`3fe28313`, amb el `test:` `3352a210` abans).

## Test de regressió

`MapScreen.reminder.test.tsx`: «opens the sheet when a failed revalidation is followed by the lists refreshing with the event».

## Lliçó

Cap de nova: un error recuperable ha de poder resoldre's per qualsevol camí, no només pel botó de reintent.
