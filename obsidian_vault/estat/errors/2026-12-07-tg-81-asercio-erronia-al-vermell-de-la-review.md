---
titol: "Una aserció errònia del vermell de la review la va detectar el verd simulat"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, vermells de la review (3c9bf181 a f9ef811b)"
fase: roig-inesperat
capa: backend
regressio: "els tests dels vermells de la review"
commit: "3c9bf181"
llico: skill
etiquetes: [error-testing, moderacio]
---

# Una aserció errònia del vermell de la review la va detectar el verd simulat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar els vermells de la review aplicant un verd mínim en un worktree d'un sol ús, un test continuava en vermell amb el verd correcte.

## Causa

L'aserció del propi test era errònia. Com que el vermell s'aturava abans de les asercions (API que encara no existia), no es podia veure. És la tercera vegada d'aquesta causa, després de [[2026-12-05-tg-81-test-d-immutabilitat-sense-anotar]] i [[2026-12-07-tg-81-typeerror-amagava-un-tall-del-test]].

## Correcció

El subagent va corregir l'aserció abans de lliurar els patches; els commits `test:` ja porten la versió bona.

## Test de regressió

Els mateixos tests, que passen amb el verd (`ef076437` a `acae3a1d`).

## Lliçó

La lliçó ja és obligatòria a la skill `testing-tdd` i al subagent `qa-tester` (validar les asercions amb el verd en una còpia d'un sol ús) i aquesta vegada ha funcionat: l'error no ha arribat a cap commit. Sense canvi nou.
