---
titol: "TG-737: un test fixava que Launch Library 2 respongués èxit buit després d'una fallida"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-737"]
font: "Issue TG-737 a Taiga: producció sense llançaments a /api/events/upcoming"
fase: prova-manual
capa: backend
regressio: "`backend/tests/unit/infrastructure/events/test_launch_library.py::test_tg737_a_failed_call_counts_towards_the_quota_and_keeps_failing`"
commit: "8690fded"
llico: convencio
etiquetes: [error-testing]
---

# TG-737: un test fixava que Launch Library 2 respongués èxit buit després d'una fallida

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A producció, `GET /api/events/upcoming` només retornava la pluja de meteors i cap llançament. Quan es va investigar, l'endpoint ja retornava 75 llançaments i Launch Library 2 responia 200: el buit era transitori. No hi ha logs de producció per saber què va fallar a la primera crida.

## Causa

`LaunchLibraryEventSource.fetch()` fixa la marca de quota abans de la crida. Si la crida fallava, la resta de l'hora retornava `[]` com a èxit. `EventService` ho desava com a «fresh» durant 1 h, en lloc de la pausa de 15 min de les fallides ([[0031-fonts-d-esdeveniments-sota-demanda]]). Un error puntual deixava, doncs, una hora sense llançaments. Un test (`test_tg50_c8_a_failed_call_also_counts_towards_the_quota`) fixava aquest comportament.

## Correcció

Dins la finestra de quota després d'una fallida, la font torna a llançar `ExternalServiceError`. La quota es conserva (cap crida extra) i el servei marca la font com a fallida.

## Test de regressió

`test_tg737_a_failed_call_counts_towards_the_quota_and_keeps_failing` i `test_tg737_calls_again_after_the_hour_following_a_failure`.

## Lliçó

Un guard de quota no pot respondre èxit buit: ha de repetir l'error, o la cache superior el marca com a fresc. Quan un test fixa un valor de retorn d'un camí d'error, comprova com el consumeix el servei.
