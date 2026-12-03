---
titol: "TG-101: un MemoryError en descodificar sortia com a UNREADABLE_IMAGE sense log"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "Review de la tasca 2/7 de TG-101 (#511); test a 8e893e5a"
fase: review
capa: backend
regressio: "infra/moderation/tests/test_image_classifier.py::test_tg101_memory_error_is_500_and_logs_only_its_type"
commit: "5617b3e7"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: un MemoryError en descodificar sortia com a UNREADABLE_IMAGE sense log

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La falta de memòria en descodificar una imatge responia 400 `UNREADABLE_IMAGE` i no deixava cap log.

## Causa

El `except Exception` que cobreix les dades corruptes també capturava `MemoryError`.

## Correcció

`MemoryError` es torna a llançar: respon 500 `INTERNAL_ERROR` i el log només en recull el tipus.

## Test de regressió

- `infra/moderation/tests/test_image_classifier.py::test_tg101_memory_error_is_500_and_logs_only_its_type`
- `infra/moderation/tests/test_image_classifier.py::test_tg101_memory_error_is_not_reported_as_unreadable`

## Lliçó

Cap canvi a skills ni convencions: cas aïllat. Una captura àmplia ha de deixar passar les fallades del servidor.

Component: [[moderation]].
