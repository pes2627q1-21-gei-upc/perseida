---
titol: "TG-62: dos tocs al mateix tick enviaven la mateixa petició"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Tests de la PR 3 de TG-62 (09/12/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/follows/hooks/useFollowState.test.tsx (dos tocs al mateix tick i lectura en vol)"
commit: "5c68a8e7c"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: dos tocs al mateix tick enviaven la mateixa petició

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb la lectura del conjunt de seguits en vol, un segon toc a «Segueix» en el mateix tick llegia l'estat anterior i enviava una altra petició.

## Causa

`onMutate` feia `await cancelQueries(...)` abans d'aplicar l'optimista, així que el segon toc veia la cache sense el canvi del primer.

## Correcció

`onMutate` aplica sempre l'optimista de forma síncrona i després cancel·la les lectures amb el `cancelQueries` per defecte (`revert: false` deixaria la consulta en `error`).

## Test de regressió

frontend/src/features/follows/hooks/useFollowState.test.tsx (dos tocs al mateix tick i lectura en vol)

## Lliçó

En un commutador optimista, el canvi es fa abans de cap `await`. Qualsevol hook amb `onMutate` ha de tenir un test de dos tocs al mateix tick i un amb una lectura en vol. Era un comportament sense test previ ([[2026-12-04-tg-66-comportaments-sense-test-previ]]).
