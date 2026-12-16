---
titol: "TG-101: el màxim entre les dues vistes podia ocultar un score invàlid i acabar en allow"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "Review de la tasca 2/7 de TG-101 (#511); test a 8e893e5a"
fase: review
capa: backend
regressio: "infra/moderation/tests/test_image_classifier.py::test_tg101_invalid_score_of_any_view_is_500"
commit: "5617b3e7"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: el màxim entre les dues vistes podia ocultar un score invàlid i acabar en allow

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En una imatge amb dues avaluacions, un `score` invàlid en una podia quedar amagat i la resposta ser `allow`.

## Causa

Només es validava el resultat de `max()`, i `max()` pot descartar el valor invàlid.

## Correcció

Es valida el `score` de cada vista abans del màxim (`is_valid_score`, compartida amb la resposta HTTP).

## Test de regressió

- `infra/moderation/tests/test_image_classifier.py::test_tg101_invalid_score_of_any_view_is_500`
- `infra/moderation/tests/test_image_classifier.py::test_tg101_invalid_score_of_any_view_is_a_server_failure`

## Lliçó

Cap canvi a skills ni convencions: cas aïllat. Les sortides d'un model es validen abans d'agregar-les.

Component: [[moderation]].
