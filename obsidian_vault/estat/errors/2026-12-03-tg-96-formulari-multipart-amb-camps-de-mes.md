---
titol: "TG-96: l'OpenAPI del formulari multipart permetia camps que el servidor rebutja"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-96"]
font: "Branca feature/TG-96-imatges-backend, commit 5e22b189 (03/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/test_api_contract.py"
commit: "5e22b189"
llico: cap
etiquetes: [error-testing, openapi, contracte, schemathesis, publicacions]
---

# TG-96: l'OpenAPI del formulari multipart permetia camps que el servidor rebutja

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`test_api_keeps_its_openapi_contract[POST /api/events/{event_id}/posts]` (schemathesis) fallava amb *ST202 Schema-valid request rejected*: un formulari amb dues parts de més responia 400 «Too many fields. Maximum number of fields is 2».

## Causa

El cos *multipart* es descriu a mà amb `openapi_extra`, i l'esquema no deia `additionalProperties: false`. El router llegeix el formulari amb `max_fields=2` (`text` i `image`), així que qualsevol altra part es rebutja, com el JSON (`extra="forbid"`). El contracte deia una cosa i el servidor en feia una altra.

## Correcció

Commit `5e22b189`: `additionalProperties: false` a l'esquema del formulari. El 400 d'un formulari amb parts de més és ara una resposta esperada per a dades que no compleixen l'esquema.

## Test de regressió

`backend/tests/integration/test_api_contract.py` (tres execucions seguides en verd).

## Lliçó

Cap: el test de contracte ja ho atrapa. Un cos descrit a mà amb `openapi_extra` ha de dir el mateix que el model que valida l'altre tipus de cos.
