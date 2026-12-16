---
titol: "TG-665: els README del frontend encara descrivien el botó «Torna a l'inici» del quiz"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-665"]
font: "Review d'AlexGa03 a la PR #219 (02/12/2026)"
fase: review
capa: docs
regressio:
commit: "cc722878"
llico: cap
etiquetes: [error-testing, quiz, documentacio]
---

# TG-665: els README del frontend encara descrivien el botó «Torna a l'inici» del quiz

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`frontend/README.md`, `README.ca.md` i `README.es.md` deien que les dues vistes del quiz tenen un botó «Back to home» / «Torna a l'inici» / «Volver al inicio». La PR l'havia tret i havia posat la `TopBar` amb «Torna», com ja deia [[frontend]].

## Causa

Es va actualitzar el vault però no es van buscar al repo les altres mencions del botó antic. Els README no es comproven amb cap test.

## Correcció

Commit `cc722878`: els tres README descriuen la `TopBar` amb «Torna» en tots els estats (pregunta, resultat, càrrega i error).

## Test de regressió

No es pot automatitzar: és text dels README. Es comprova buscant el text antic (`Back to home`, `Torna a l'inici`, `Volver al inicio`) a `frontend/README*.md`.

## Lliçó

Cap: [[actualitzacio-del-vault]] ja diu que, si un README contradiu el vault, es corregeix el README. Quan un canvi treu un element de la UI, es busca el seu text a tot el repo, no només al vault.
