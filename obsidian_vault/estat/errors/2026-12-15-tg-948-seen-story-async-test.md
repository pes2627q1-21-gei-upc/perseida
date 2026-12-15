---
titol: "El test de la story aprovada llegia l'accessibilitat abans de carregar les vistes"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-948"]
font: "Jest a Docker durant la revisió dels mutants de TG-948"
fase: ci-mutants
capa: frontend-test
regressio: "frontend/src/features/posts/components/HomeFeedScreen.test.tsx::shows active stories above feed posts and returns to the feed after closing one"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948, mutation]
---

# El test consultava l'etiqueta abans que es carreguessin les vistes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `corregit`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En afegir una asserció exacta per a la story no vista, el test trobava primer l'etiqueta sense l'estat «sense veure» i fallava de manera intermitent.

## Causa

`useSeenStories` llegeix l'estat de manera asíncrona; `findByRole` amb una expressió parcial podia retornar abans d'acabar la consulta.

## Correcció

Esperar el nom accessible complet que inclou «sense veure» abans de comprovar-lo.

## Test de regressió

`frontend/src/features/posts/components/HomeFeedScreen.test.tsx::shows active stories above feed posts and returns to the feed after closing one`.

## Lliçó

Quan el nom accessible evoluciona durant la càrrega, el test ha d'esperar l'estat final amb el nom exacte.
