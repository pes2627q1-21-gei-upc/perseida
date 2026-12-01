---
titol: "TG-644: l'error de la pàgina següent tapava la llista i treia el botó «Nova sortida»"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-644"]
font: "Revisió del subagent reviewer-arquitectura sobre el diff de la branca, 01/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/features/outings/components/OutingsScreen.test.tsx (error de la pàgina següent, error final) i OutingList.test.tsx"
commit: "5bdfeb13"
llico: cap
etiquetes: [error-testing]
---

# TG-644: l'error de la pàgina següent tapava la llista i treia el botó «Nova sortida»

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si fallava `fetchNextPage` amb la primera pàgina ja carregada, el panell d'error de pantalla completa se superposava a la llista i el botó «Nova sortida» desapareixia. Reintentar tornava a demanar totes les pàgines.

## Causa

Amb `useInfiniteQuery`, `isError` és cert també quan només falla una pàgina posterior, i `isSuccess` passa a fals. La pantalla seguia la lògica de `useQuery`, on un error era sempre un error de tota la llista. Els tests del TDD només cobrien l'error de la primera pàgina.

## Correcció

El panell d'error només surt si no hi ha dades. Si falla la pàgina següent, la llista i «Nova sortida» es mantenen i al peu hi ha una fila amb l'error i «Torna-ho a provar» (`onRetryMore`), que només torna a demanar aquesta pàgina i només si l'error és reintentable. `onEndReached` no demana res mentre hi ha un error de pàgina, perquè no es reintenti en bucle.

## Test de regressió

- `OutingsScreen.test.tsx`: llista i botó visibles amb l'error, reintent només de la pàgina fallida, i el cas de l'error final (401) sense reintent.
- `OutingList.test.tsx`: la fila d'error al peu i el botó segons `onRetryMore`.

## Lliçó

Cap canvi de skill: és un cas de revisió que ja s'ha cobert amb tests. Quan una llista passa de `useQuery` a `useInfiniteQuery`, cal un test per a l'error d'una pàgina posterior; si es repeteix, la lliçó passa a ser obligatòria.
