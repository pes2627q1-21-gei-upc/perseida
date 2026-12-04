---
titol: "TG-101: un text que no cabia al context del model donava 500"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); commits 46193538 i 5212a381; com es va detectar no consta (fase pendent de confirmar)"
fase: review
capa: backend
regressio: "infra/moderation/tests/test_text_classifier.py::test_tg101_text_that_exceeds_the_context_is_flagged"
commit: "5212a381"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: un text que no cabia al context del model donava 500

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un text dins del límit del contracte que no cabia al context de `llama-server` responia 500.

## Causa

L'error de context excedit de `llama-server` (400) es tractava com qualsevol altra fallada del model.

## Correcció

Aquest error concret dona `flagged` sense categoria; qualsevol altre error continua sent un 500.

## Test de regressió

- `infra/moderation/tests/test_text_classifier.py::test_tg101_text_that_exceeds_the_context_is_flagged`
- `infra/moderation/tests/test_text_classifier.py::test_tg101_any_other_error_answer_still_raises`

## Lliçó

Cap: cas aïllat de la integració amb `llama-server`, cobert pels tests.

Component: [[moderation]].
