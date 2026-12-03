---
titol: "TG-78: el 400 d'un cos il·legible no era documentat a la suspensió"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-78"]
font: "Verificació local de la resposta a la review de la PR #217 (03/12/2026)"
fase: ci-mutants
capa: backend
regressio: "backend/tests/integration/test_admin_users_api.py::test_an_unreadable_suspension_body_is_a_documented_400"
commit: "pendent (commits `test:` i `fix(admin)` de la persona responsable)"
llico: cap
etiquetes: [error-testing, contracte, openapi]
---

# TG-78: el 400 d'un cos il·legible no era documentat a la suspensió

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`test_api_keeps_its_openapi_contract` (schemathesis) fallava només en algunes execucions amb `ST103 Undocumented status code` a `PUT /api/admin/users/{user_id}/suspension`: rebia 400 i la ruta només documentava 200, 401, 403, 404, 409, 422, 500 i 503.

## Causa

Quan el cos no és JSON, FastAPI respon 400 (`HTTP_400`) abans d'arribar a la ruta. Les altres rutes amb cos (denúncies, sortides, dispositius, xat directe) documenten aquest 400, però la de suspensió no el tenia a `responses`. Com que schemathesis genera cossos a l'atzar, només fallava quan en sortia un d'il·legible.

## Correcció

`400: _problem("El cos de la petició no es pot llegir (codificació no vàlida).")` a la ruta `suspend_user` de `backend/app/infrastructure/users/admin_router.py`, i regeneració de `frontend/openapi/openapi.json` i `frontend/src/shared/api/schema.d.ts`.

## Test de regressió

`backend/tests/integration/test_admin_users_api.py::test_an_unreadable_suspension_body_is_a_documented_400`: és determinista (no depèn de l'atzar de schemathesis). En vermell fallava amb `KeyError: '400'`. Amb la correcció, el test de contracte va passar 3 cops seguits.

## Lliçó

Cap per ara: primer cas al registre. Si es repeteix, caldrà afegir a la skill `backend-adaptador` que tota ruta amb cos documenta el 400.

Component: [[api]].
