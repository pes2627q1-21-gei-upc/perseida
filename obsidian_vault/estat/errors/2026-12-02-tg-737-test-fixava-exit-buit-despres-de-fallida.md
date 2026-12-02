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

## Diagnòstic

1. **Hipòtesis de la issue:** cache de Redis buida o antiga, Launch Library 2 (LL2) no accessible des de producció, o configuració diferent entre producció i local.
2. **Producció:** `GET /api/events/upcoming?days=30` retornava 75 `launch`, 2 `lunar` i 3 `meteor_shower`. Per tant, el símptoma ja no es reproduïa i la hipòtesi d'una configuració o xarxa trencada de forma permanent queda descartada.
3. **LL2:** `GET https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=1&mode=normal` responia 200 amb 467 llançaments. La font estava viva i sense clau.
4. **Codi:** es va llegir el camí complet, `EventService._refresh_source` (`event_service.py`) i `LaunchLibraryEventSource.fetch` (`launch_library.py`). El servei captura `ExternalServiceError`, desa la marca `failed` 15 min i serveix PostgreSQL. Però `fetch()` fixa `_last_call` abans de la crida; si falla, la propera crida dins l'hora retorna `_last_drafts` (buida) sense error.
5. **Confirmació:** un test amb `respx` (503 i després mitja hora) reprodueix que `fetch()` retorna `[]` en lloc de fallar. Aquest comportament el fixava un test existent, `test_tg50_c8_a_failed_call_also_counts_towards_the_quota`.

> [!warning] Què no es va poder confirmar
> No hi ha logs de producció (`docker logs`), així que no se sap quina va ser la **primera** fallida de LL2 (timeout de 10 s, 429 per quota, xarxa…). El que sí s'ha demostrat és el defecte que la convertia en una hora sense llançaments. Si torna a passar, mira els logs del servei: el warning `Event source launch_library_2 failed (...)` en diu el motiu.

## Causa

Dues peces, que només juntes donen el símptoma:

1. Una crida fallida a LL2 (motiu original desconegut, transitori).
2. `LaunchLibraryEventSource.fetch()` fixa la marca de quota (`_last_call`, 1 crida/h) **abans** de fer la crida. Si falla, la resta de l'hora retornava `[]` com a **èxit**. `EventService` ho desava com a «fresh» durant 1 h (marca `events:launch_library_2`), en lloc de la pausa de 15 min de les fallides ([[0031-fonts-d-esdeveniments-sota-demanda]]), i no es tornava a provar. Si PostgreSQL no tenia llançaments (no n'hi havia de crides anteriors), `/api/events/upcoming` només retornava els esdeveniments sense font externa: la Gemínides.

Un test (`test_tg50_c8_a_failed_call_also_counts_towards_the_quota`) fixava aquest comportament com a correcte.

## Correcció

A `launch_library.py`, la font desa l'últim `ExternalServiceError` (`_last_error`) i el neteja en una crida correcta. Dins la finestra de quota, si l'última crida va fallar, `fetch()` torna a llançar aquest error en lloc de retornar `[]`. Resultat:

- La quota es conserva: cap crida extra a LL2 dins l'hora.
- `EventService` veu l'error, marca la font com a `failed` 15 min i serveix PostgreSQL.
- Passada 1 h de la crida fallida, la font torna a cridar LL2.

## Test de regressió

`test_tg737_a_failed_call_counts_towards_the_quota_and_keeps_failing` i `test_tg737_calls_again_after_the_hour_following_a_failure`.

## Lliçó

Un guard de quota no pot respondre èxit buit: ha de repetir l'error, o la cache superior el marca com a fresc. Quan un test fixa un valor de retorn d'un camí d'error, comprova com el consumeix el servei.
