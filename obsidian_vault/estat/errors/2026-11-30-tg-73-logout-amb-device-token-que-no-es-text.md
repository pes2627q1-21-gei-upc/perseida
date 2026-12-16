---
titol: "TG-73: el contracte «204 sempre» del logout no cobria un `device_token` que no és text"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-73"]
font: "Sessió de TG-73 (30/11/2026)"
fase: review
capa: backend
regressio: "backend/tests/unit/infrastructure/auth/test_auth_router.py"
commit: "867388e2"
llico: cap
etiquetes: [error-testing]
---

# TG-73: el contracte «204 sempre» del logout no cobria un `device_token` que no és text

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El contracte de `POST /api/auth/logout` és «204 sempre», però no cobria un `device_token` que no és text. La revisió d'arquitectura (subagent `reviewer-arquitectura`) ho va assenyalar.

## Causa

El contracte només s'havia provat amb textos (un `device_token` buit o massa llarg, `4d4f391a`); un valor que no és text no tenia cap test ni tractament.

## Correcció

Un validador `before` a l'esquema del logout ignora qualsevol `device_token` que no és text (`867388e2`); si la baixa falla tampoc no es dona de baixa (després, la baixa va per `google_sub` i també es fa amb un compte suspès o esborrat), i el logout respon 204 igualment.

## Test de regressió

`backend/tests/unit/infrastructure/auth/test_auth_router.py` i `backend/tests/integration/devices/test_logout_devices_api.py` (commit de test en vermell `e0f6fde6`).

## Lliçó

Quan un endpoint promet «sempre X», cal un test per a cada tipus de valor d'entrada que el podria trencar, no només textos. Cap canvi de skill de moment.
