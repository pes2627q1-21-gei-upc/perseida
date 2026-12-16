---
titol: "TG-101: el classificador de text no es tancava si el lifespan sortia amb un error"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "SonarCloud python:S9152 a la PR #226 (TG-101, #511); test a 8022bca0"
fase: review
capa: backend
regressio: "infra/moderation/tests/test_close.py::test_tg101_text_classifier_is_closed_when_the_lifespan_exits_with_an_error"
commit: "8022bca0"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: el classificador de text no es tancava si el lifespan sortia amb un error

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si el `lifespan` del servei sortia amb una excepció o una cancel·lació, el classificador de text no es tancava. Ho va assenyalar SonarCloud (`python:S9152`) a la PR #226.

## Causa

`loader.close()` anava després del `yield` sense `try`/`finally`, de manera que només s'executava en una sortida normal.

## Correcció

El `yield` va dins d'un `try` i `loader.close()` al `finally`. L'excepció o la cancel·lació es continuen propagant.

## Test de regressió

- `infra/moderation/tests/test_close.py::test_tg101_text_classifier_is_closed_when_the_lifespan_exits_with_an_error`

## Lliçó

Cap canvi a skills ni convencions: cas aïllat, i l'anàlisi de SonarCloud a la PR ja el detecta.

Component: [[moderation]].
