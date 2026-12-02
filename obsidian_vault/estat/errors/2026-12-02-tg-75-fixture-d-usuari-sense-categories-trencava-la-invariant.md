---
titol: "TG-75: el fixture d'un usuari sense antelacions trencava la invariant de NotificationPreference"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/test_event_notification_service.py::test_tg75_a_user_without_lead_times_gets_nothing"
commit: "9c1a0e59"
llico: cap
etiquetes: [error-testing]
---

# TG-75: el fixture d'un usuari sense antelacions trencava la invariant de NotificationPreference

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test «un usuari sense antelacions no rep res» fallava en construir el candidat, abans d'arribar a cap asserció del servei: `NotificationPreference.create` llançava un error de validació.

## Causa

L'ajudant `_candidate(lead_times=[])` fixava sempre la categoria `LUNAR`, i el domini no admet categories sense cap antelació (`categories` no buides exigeixen almenys una `lead_time`). El fixture, escrit pel `qa-tester`, descrivia un estat impossible.

## Correcció

L'ajudant accepta `categories`, i el cas d'«apagat» passa `categories=[]` amb `lead_times=[]` (commit `test:` separat, `9c1a0e59`, abans del `feat:`). També es va afegir el tipus de retorn de `_event_in_23_hours` que demanava mypy.

## Test de regressió

El mateix test, ara amb `_candidate(lead_times=[], categories=[])`.

## Lliçó

Cap de nova (cas aïllat): un fixture ha de construir estats que el domini permet; el més fàcil és fer-lo amb el constructor del domini (`create`) i no amb valors fixos que no es poden variar.
