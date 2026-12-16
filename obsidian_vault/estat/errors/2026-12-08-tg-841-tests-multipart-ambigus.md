---
titol: "TG-841: dos tests del formulari multipart provaven dues coses alhora"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Validació del vermell de TG-841 amb implementació temporal (qa-tester, 08/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "tests/unit/infrastructure/stories/test_stories_router.py::test_tg841_a_multipart_form_without_any_part_is_422_for_the_image i ::test_tg841_a_malformed_multipart_form_is_422[misnamed-file]"
commit: "90223a80"
llico: cap
etiquetes: [error-testing]
---

# Dos tests del formulari multipart fallaven amb una implementació correcta

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb la implementació temporal, dos casos del test multipart fallaven: «sense imatge» i «fitxer de més».

## Causa

Els tests eren ambigus: «sense imatge» enviava també una part `text`, i la part de més es detectava abans que faltava `image`; «fitxer de més» enviava dos fitxers i Starlette respon 400 (`max_files=1`) abans de validar.

## Correcció

Abans del commit `test:` es van separar els casos: un formulari sense cap part (→ 422 a `image`) i un fitxer amb un altre nom (→ 422 a `photo`).

## Test de regressió

Els dos tests de la columna `regressio`.

## Lliçó

Cap: cada cas d'error ha de provocar una sola causa.
