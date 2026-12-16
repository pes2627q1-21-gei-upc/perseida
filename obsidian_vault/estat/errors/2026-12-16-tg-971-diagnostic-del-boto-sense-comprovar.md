---
titol: "TG-971: primer diagnòstic del «+» sense fotos, quan el problema era la llista amb flex 1"
tipus: error-testing
estat: corregit
data: "2026-12-16"
us: ["TG-971"]
font: "Prova manual al Chrome (390 px) durant TG-971"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/posts/components/EventPhotoCarousel.story.test.tsx"
commit: "ce16df5d"
llico: cap
etiquetes: [error-testing]
---

# TG-971: primer diagnòstic del «+» sense fotos, quan el problema era la llista amb flex 1

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb `flexGrow: 0, flexShrink: 0` quan no hi ha fotos, el «+» seguia a la dreta al navegador.

## Causa

El diagnòstic inicial (llista buida que creix a RN Web) no s'havia comprovat. L'esdeveniment de prova tenia 1 foto, amb la llista a `flex: 1` (215 px de 327), i per això el «+» quedava lluny d'ella. El test dels estils no ho detectava: mirava el valor de l'estil, no el resultat.

## Correcció

La llista és sempre `flexGrow: 0, flexShrink: 1`. Els tests comproven aquests dos valors i el layout es va mesurar al Chrome.

## Test de regressió

`EventPhotoCarousel.story.test.tsx` i el test «has a round add button…» d'`EventPhotoCarousel.test.tsx`.

## Lliçó

Cap canvi de skill: es va detectar a la prova manual. Mesurar el layout al navegador abans de fixar la causa.
