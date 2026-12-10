---
titol: "L'estat nou rejected trencava dos tests d'integració de l'OpenAPI"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-812"]
font: "TG-812, tasca 1/5 (#844); branca feature/TG-812-moderation-review-domain, verd del cicle A detectat al cicle C"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/chat/test_chat_api.py (test_tg81_t6_the_openapi_message_schema_requires_the_moderation_status) i backend/tests/integration/direct_chat/test_direct_api_rest.py (test_tg81_t6_the_openapi_schemas_of_the_direct_chat_have_the_state)"
commit: "b17b8e75"
llico: cap
etiquetes: [error-testing, moderacio, openapi]
---

# L'estat nou `rejected` trencava dos tests d'integració de l'OpenAPI

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Des del commit `28e2376d` (el `feat:` del cicle A, domini) fallaven dos tests d'integració:

- `backend/tests/integration/chat/test_chat_api.py::test_tg81_t6_the_openapi_message_schema_requires_the_moderation_status`;
- `backend/tests/integration/direct_chat/test_direct_api_rest.py::test_tg81_t6_the_openapi_schemas_of_the_direct_chat_have_the_state`.

El conjunt d'estats de l'esquema OpenAPI tenia `rejected` de més. No es va veure fins que `qa-tester` va passar la suite sencera al cicle C.

## Causa

El cicle A va afegir `ModerationStatus.REJECTED`. Aquests dos tests repeteixen a mà els estats esperats en un conjunt propi (`STATUSES` a `test_chat_api.py`, `statuses` a `test_direct_api_rest.py`), així que un valor nou de l'enum els trenca. L'agent principal va verificar el verd del cicle A només amb `tests/unit` (4017 verds) i els tests de xat i publicacions del frontend, no amb la integració.

## Correcció

`rejected` afegit als dos conjunts d'estats esperats dins del commit `test:` del cicle C (`b17b8e75`), amb l'aprovació de la persona responsable.

## Test de regressió

Els mateixos dos tests:

- `backend/tests/integration/chat/test_chat_api.py::test_tg81_t6_the_openapi_message_schema_requires_the_moderation_status`;
- `backend/tests/integration/direct_chat/test_direct_api_rest.py::test_tg81_t6_the_openapi_schemas_of_the_direct_chat_have_the_state`.

## Lliçó

Cap canvi de skill. Quan un canvi toca un enum que surt a l'API (OpenAPI), el verd es verifica amb la suite sencera (unitaris i integració), no només amb `tests/unit`. Abans, cal cercar amb `grep` les constants de test que repeteixen els valors de l'enum.

Errors semblants, però amb una altra causa: [[2026-12-01-tg-668-rebase-trenca-tests-per-la-paginacio]] (no es van tornar a passar tots els tests després d'un rebase) i [[2026-12-08-tg-81-trama-nova-trencava-tests-ws]] (un canvi del verd trencava tests d'integració que fixaven les trames exactes).
