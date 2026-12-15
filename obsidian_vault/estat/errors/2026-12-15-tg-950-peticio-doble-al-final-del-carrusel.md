---
titol: "TG-950: el carrusel de fotos demanava dues vegades la mateixa pàgina"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-950"]
font: "Execució repetida del test del carrusel durant la verificació de TG-963"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/posts/components/EventPhotoCarousel.test.tsx::does not ask twice for the same page while it is loading, and shows a spinner at the end"
commit: "399ab596"
llico: cap
etiquetes: [error-testing]
---

# Dos `endReached` seguits cancel·laven i repetien la petició de la pàgina següent

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test del carrusel (T5) que comprova que no es demana dues vegades la mateixa pàgina fallava entre un 25 i un 50 % de les vegades, també amb els tests ja commitejats. `cursors` rebia `'c1'` dues vegades. No passava mai en una sola execució: només es veia repetint-lo.

## Causa

La guarda `canAsk` depèn d'`isFetchingNextPage`, que és estat de React i s'actualitza de manera asíncrona. Dos `endReached` síncrons passaven tots dos la guarda. `fetchNextPage()` de TanStack Query té per defecte `cancelRefetch: true`: cancel·la la petició en vol i en fa una de nova. Que passés o no depenia de si React havia pintat entre els dos esdeveniments. Una guarda sobre estat de React no atura dues crides del mateix tick.

## Correcció

Una funció estable `askNext` = `fetchNextPage({ cancelRefetch: false })`, que serveixen `onEndReached` i l'autocàrrega (que manté el límit de 5 peticions). El reintent després d'un error de pàgina segueix cridant `fetchNextPage()` normal, a propòsit.

## Test de regressió

`EventPhotoCarousel.test.tsx::does not ask twice for the same page while it is loading, and shows a spinner at the end`. El test ja existia, però només fallava a vegades. Després de la correcció passa 30 de 30 vegades seguides, i la suite sencera del fitxer 10 de 10.

## Lliçó

Cap canvi de skill: és un cas puntual d'un test intermitent que el demostrava. Si es repeteix amb un altre `fetchNextPage` o `onEndReached`, cal afegir a la skill `frontend-crida-api` que, en llistes paginades, la guarda no pot dependre d'estat de React i s'ha de passar `cancelRefetch: false`. Per detectar-ho, els tests d'una carrera s'executen en bucle (30 vegades) abans de donar-los per bons.
