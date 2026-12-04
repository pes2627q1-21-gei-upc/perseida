---
titol: "TG-78: un NUL a la cerca d'usuaris donava 500"
tipus: error-testing
estat: obert
data: "2026-12-04"
us: ["TG-78"]
font: "Segona review de la PR #217 (04/12/2026)"
fase: review
capa: backend
regressio: "backend/tests/integration/test_admin_users_api.py::test_the_list_rejects_out_of_range_parameters (casos `a\\x00b` i `\\x00`)"
commit: "f888aa75"
llico: skill
etiquetes: [error-testing, seguretat, validacio]
---

# TG-78: un NUL a la cerca d'usuaris donava 500

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`GET /api/admin/users?q=a%00b` amb sessió d'admin responia `500 INTERNAL_ERROR`: PostgreSQL rebutja el NUL (`invalid byte sequence for encoding "UTF8": 0x00`).

## Causa

El paràmetre `q` només tenia `max_length`; el `.strip()` no treu el NUL i el text arribava a l'`ILIKE`. Les entitats d'esdeveniments i de zones ja validaven el NUL amb `pattern`, però els paràmetres de consulta no tenien cap pauta que ho recordés.

## Correcció

`pattern=r"^[^\x00]*$"` al `Query` de `q` (`admin_router.py`), com fan `events/models.py` i `observation_zones/models.py`. Ara és un 422 `VALIDATION_ERROR` ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]). Test en vermell a `81292eb3`.

## Test de regressió

Dos casos nous (`a\x00b` i `\x00`) a la taula de paràmetres rebutjats del llistat.

## Lliçó

Skill (pendent): `backend-adaptador` hauria de dir que tot paràmetre de text d'un router (`Query`, `Path`) que arribi a PostgreSQL rebutja el NUL al límit.
