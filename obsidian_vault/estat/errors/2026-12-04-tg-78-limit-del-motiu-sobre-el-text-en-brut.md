---
titol: "TG-78: el límit de 500 del motiu es comprovava sobre el text en brut"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-78"]
font: "Tercera review de la PR #217 (04/12/2026)"
fase: review
capa: backend
regressio: "backend/tests/integration/test_admin_users_api.py::test_the_length_limit_is_decided_on_the_cleaned_reason"
commit: ""
llico: cap
etiquetes: [error-testing, validacio, contracte]
---

# TG-78: el límit de 500 del motiu es comprovava sobre el text en brut

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un motiu de 500 caràcters visibles amb algun d'invisible el domini l'acceptava, però `PUT /api/admin/users/{user_id}/suspension` el rebutjava amb 422 `VALIDATION_ERROR`. `SUSPENSION_REASON_TOO_LONG` no podia sortir mai pel PUT, tot i que el vault i el catàleg deien que sí, i el 422 de l'OpenAPI no esmentava `SUSPENSION_REASON_EMPTY` ni `SUSPENSION_REASON_TOO_LONG`.

## Causa

`SuspendUserRequest` tenia `max_length=500` abans que el domini netegés el motiu amb `clean_user_text`. La mateixa regla estava duplicada a dues capes amb text diferent. Va aparèixer en moure la neteja al domini a la segona review ([[2026-12-04-tg-78-motiu-netejat-com-a-text-extern]]) sense revisar el límit de l'HTTP.

## Correcció

L'HTTP deixa `min_length=1` i un sostre ampli de 2000 contra abusos; la llargada la decideix només el domini, sobre el text net. El 422 de l'OpenAPI documenta `VALIDATION_ERROR`, `SUSPENSION_REASON_EMPTY` i `SUSPENSION_REASON_TOO_LONG`. `openapi.json` i `schema.d.ts` regenerats. Vegeu [[api#Gestió d'usuaris (TG-78)]].

## Test de regressió

Tres tests d'integració: 500 visibles més invisibles s'accepta; 501 visibles és `SUSPENSION_REASON_TOO_LONG`; només invisibles és `SUSPENSION_REASON_EMPTY` (aquest ja passava, és una guarda). A la taula de rebutjats, `"x"*501` passa a `"x"*2001`.

## Lliçó

Cap: és una conseqüència de la lliçó de [[2026-12-04-tg-78-motiu-netejat-com-a-text-extern]]. Si aquella pauta passa a `backend-entitat-domini`, que digui també que un límit del domini no es duplica a l'esquema HTTP.
