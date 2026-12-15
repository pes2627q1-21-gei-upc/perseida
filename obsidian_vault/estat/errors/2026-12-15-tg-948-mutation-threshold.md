---
titol: "La primera execució de mutacions de TG-948 no arribava al llindar"
tipus: error-testing
estat: obert
data: "2026-12-15"
us: ["TG-948"]
font: "pnpm test:mutation --base-branch origin/develop en Docker durant TG-948"
fase: ci-mutants
capa: frontend-test
regressio: "Stryker sobre les línies modificades de FeedStories i useFeedStories"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948, mutation]
---

# La primera execució de mutacions de TG-948 no arribava al llindar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera execució completa de Stryker va acabar amb un score del 54,65 %, per sota del 70 % obligatori. També hi va haver un mutant amb timeout.

## Causa

Els tests inicials verificaven la presència de la safata, l'obertura i el tancament del visor, però no distingien diversos estats accessibles, l'estat de lectura, la propietat de la story ni la càrrega de stories de diversos esdeveniments.

## Correcció

Ampliar les proves del feed i de `useFeedStories` per comprovar el contracte del carrusel, els estats de moderació i lectura, la càrrega per esdeveniment, els errors transitoris i la resposta buida.

## Test de regressió

`pnpm test:mutation --base-branch origin/develop` al contenidor Docker. Cal confirmar score final igual o superior a 70 % i cap timeout.

## Lliçó

Verificar només el flux principal deixa comportaments propers sense xarxa de seguretat; Stryker ajuda a identificar-los.
