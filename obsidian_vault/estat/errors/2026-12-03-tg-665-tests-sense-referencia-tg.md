---
titol: "TG-665: els tests del quiz es deien «#665» i tres havien perdut la referència a TG-61"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-665", "TG-61"]
font: "Review de raquelrubiosuarez a la PR #219 (03/12/2026)"
fase: review
capa: frontend
regressio:
commit: "d01d30a3"
llico: cap
etiquetes: [error-testing, quiz, tracabilitat]
---

# TG-665: els tests del quiz es deien «#665» i tres havien perdut la referència a TG-61

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A `QuizScreen.test.tsx`, els tests nous es deien `#665 …`. Tres tests que abans es deien `TG-61 …` (tornar des del resultat, anar a l'inici sense historial i tornar abans de respondre) es van reanomenar a `#665 …` i van perdre la referència a TG-61, la US del criteri que validen.

## Causa

Es va fer servir la forma de Taiga per a les issues (`#665`) en lloc de `TG-NN`, i en reanomenar els tests es va substituir la referència en lloc d'afegir-la.

## Correcció

Commit `d01d30a3`: els tres tests reanomenats es diuen `TG-61 TG-665 …` i la resta, `TG-665 …`.

## Test de regressió

No en cal: és el nom dels tests. Es comprova que cap test de `frontend/src` comenci per `#`.

## Lliçó

Cap: [[testing]] ja diu que el test es nomena amb la referència de la US que valida, i `AGENTS.md` fixa la forma `TG-NN`. Quan un test canvia de motiu, s'hi afegeix la referència nova sense treure la que ja tenia.
