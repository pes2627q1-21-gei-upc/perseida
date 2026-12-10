---
titol: "Un test d'immutabilitat comitejat feia fallar mypy"
tipus: error-testing
estat: corregit
data: "2026-12-05"
us: ["TG-81"]
font: "TG-81 (#707); branca feature/TG-81-moderation-domain"
fase: roig-inesperat
capa: backend
regressio: ""
commit: "9cb3bf64"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un test d'immutabilitat comitejat feia fallar mypy

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`mypy` fallava en el verd per l'assignació a un camp d'un model `frozen` dins del test.

## Causa

En el vermell, els errors de l'API que encara no existia amagaven aquest, que no depenia del codi.

## Correcció

Afegit `# type: ignore[misc]`, com a la resta de tests d'immutabilitat.

## Test de regressió

Cap: ho comprova `mypy`.

## Lliçó

En el vermell, revisa que tots els errors de `mypy` siguin per l'API que falta. Cap canvi de skill.
