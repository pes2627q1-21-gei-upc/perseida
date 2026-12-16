---
titol: "TG-101: les imatges amb transparència i de 16 bits s'avaluaven com una imatge llisa"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); commits 6884621c i fd1ca60c; detectat a la primera review de la tasca"
fase: review
capa: backend
regressio: "infra/moderation/tests/test_image_classifier.py::test_tg101_transparency_is_evaluated_over_white_and_black"
commit: "fd1ca60c"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: les imatges amb transparència i de 16 bits s'avaluaven com una imatge llisa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El model rebia una imatge llisa, sense el contingut, amb imatges amb transparència o de 16 bits.

## Causa

La conversió directa a RGB descarta el canal de transparència i retalla els valors d'alta profunditat.

## Correcció

Les imatges amb transparència s'avaluen sobre fons blanc i negre i es pren el màxim; els modes d'alta profunditat es rebutgen.

## Test de regressió

- `infra/moderation/tests/test_image_classifier.py::test_tg101_transparency_is_evaluated_over_white_and_black`
- `infra/moderation/tests/test_image_classifier.py::test_tg101_16_bit_png_is_unreadable`
- `infra/moderation/tests/test_image_classifier.py::test_tg101_high_depth_modes_are_unreadable`

## Lliçó

Cap: cas propi de la preparació d'imatges, cobert pels tests.

Component: [[moderation]].
