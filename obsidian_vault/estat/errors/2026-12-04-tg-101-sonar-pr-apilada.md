---
titol: "TG-101: SonarQube Cloud compta codi de develop com a nou en una PR apilada"
tipus: error-testing
estat: obert
data: "2026-12-04"
us: ["TG-101"]
font: "PR #243, run 47408064399 (job sonar) i API de SonarQube Cloud"
fase: ci-mutants
capa: infra
regressio: "No automatitzat: és el comportament de la CI amb PR apilades; es comprova a l'anàlisi de la PR"
commit:
llico: cap
etiquetes: [error-testing, ci, sonarqube]
---

# SonarQube Cloud compta codi de develop com a nou en una PR apilada

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La PR #243 falla el Quality Gate amb un 71,9 % de cobertura del codi nou (cal un 90 %). Les 38 línies sense cobrir són de 8 fitxers del frontend que la PR no toca. Els fitxers del backend de la PR surten al 100 %.

## Causa

La CI analitza el commit `refs/pull/243/merge`, que en aquesta pila porta els canvis recents de `develop`. SonarQube Cloud, en canvi, compara amb la branca pare (`feature/TG-101-moderation-compose`, `1e8af7ce`), que no els té. Els canvis de `develop` compten com a codi nou i, com que el job `frontend` no s'executa, no tenen cobertura: 97 / (97 + 38) = 71,9 %.

## Correcció

Rebasada la pila (#237 i #243) sobre `develop` amb `gh stack rebase` (04/12/2026). Pendent de comprovar a l'anàlisi de SonarQube Cloud.

## Test de regressió

No automatitzat. Es comprova a l'anàlisi de SonarQube Cloud de la PR.

## Lliçó

Pendent de confirmar la correcció. Proposta: afegir-ho a [[pr-apilades-amb-gh-stack]].
