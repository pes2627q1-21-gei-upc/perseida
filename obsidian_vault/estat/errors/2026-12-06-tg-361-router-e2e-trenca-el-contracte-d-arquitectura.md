---
titol: "TG-361 · El router de test-login important `users` trenca el contracte d'arquitectura"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Job `backend` de la CI de les PR #257 i #259; `tests/architecture/test_layer_dependencies.py`"
fase: ci-mutants
capa: backend
regressio: "backend/tests/architecture/test_layer_dependencies.py::test_auth_infrastructure_does_not_depend_on_users"
commit: "4a62f507 (fix), 1a4ba55f (refactor de la review)"
llico: skill
etiquetes: [error-testing, e2e, arquitectura]
---

# El router de test-login important `users` trenca el contracte d'arquitectura

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El job `backend` de la CI va fallar amb 1 test de 5162: `test_auth_infrastructure_does_not_depend_on_users` («`infrastructure/auth/e2e_router.py` imports `app.infrastructure.users.tables`»). La cobertura (99,42 %) i la resta de tests eren verds, i el job `sonar` va fallar només perquè depèn del `backend`.

## Causa

El router `POST /api/auth/test-login` vivia a `app/infrastructure/auth/` però el seu `SqlTestRoleStore` actualitza `UserRow`/`UserIdentityRow`, de la feature `users`. El contracte diu que la infraestructura d'`auth` no coneix `users` (només `main.py` les compon). Localment només s'havien executat els tests dirigits del seed i del login, no el directori `tests/architecture` complet amb el router ja a lloc.

## Correcció

El router va a `app/e2e/router.py`, al costat del seed (que ja coneix totes les features). `main.py`, el seed i el test del login actualitzen la importació. El test d'arquitectura no es toca.

A la review de la PR #257 es va veure que `app/e2e/` quedava fora de les capes i el contracte `layers` d'import-linter no el vigilava. El mode E2E es va moure a `app/infrastructure/e2e/` (una feature d'infraestructura que compon `auth` i `users`, com `main.py`), el port `TestRoleStore` al domini d'`auth` i el seed a `python -m app.infrastructure.e2e.seed`. El test d'`infrastructure/auth` continua verd. Vegeu [[backend-hexagonal#Mode E2E]].

## Test de regressió

El mateix test d'arquitectura, que ja era el que va detectar el problema: vermell a la CI, verd en local amb la correcció (52 tests dels contractes, el login E2E i el guard del seed).

## Lliçó

Abans de pujar codi backend nou, executar `pytest tests/architecture` complet, no només els tests de la peça. Aplicada a la skill `backend-adaptador` (secció «Tests» i checklist final).
