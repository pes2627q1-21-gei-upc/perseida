---
titol: "Un conjunt d'avaluació que no és UTF-8 arrossegava el contingut a l'error"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de la tasca 6/7 de TG-101 (#515); branca feature/TG-101-moderation-dataset"
fase: review
capa: backend
regressio: "backend/tests/unit/scripts/test_evaluate_moderation.py"
commit:
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un conjunt d'avaluació que no és UTF-8 arrossegava el contingut a l'error

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la review de l'avaluació del text de [[moderation]]: amb un conjunt que no és UTF-8, l'script llançava un `UnicodeDecodeError`, que porta a dins el contingut del fitxer.

## Causa

`load_dataset` no tractava l'error de descodificació, i els tests existents no cobrien cap entrada que no fos UTF-8.

## Correcció

`load_dataset` el converteix en un `ValueError` amb `from None`, sense el contingut.

## Test de regressió

`backend/tests/unit/scripts/test_evaluate_moderation.py`: `test_tg101_load_dataset_rejects_a_set_that_is_not_utf8_without_quoting_it` i `test_tg101_main_propagates_the_error_of_a_set_that_is_not_utf8`.

## Lliçó

Cap canvi de skill ni de convenció: el cas queda cobert pels tests.
