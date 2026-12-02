---
titol: "TG-75: run() no aïllava els errors fora de la crida al push"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026); review de la PR del servei (TG-773)"
fase: review
capa: backend
regressio: "backend/tests/unit/application/test_event_notification_service.py::test_tg75_a_claim_that_raises_for_one_user_does_not_stop_the_others"
commit: "ad9a02dc"
llico: cap
etiquetes: [error-testing]
---

# TG-75: run() no aïllava els errors fora de la crida al push

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Una excepció en carregar l'audiència, en llegir el registre o en reclamar un avís aturava tota l'execució: la resta d'esdeveniments i usuaris no rebien el recordatori fins a la pròxima passada (i un error repetit els bloquejava sempre).

## Causa

Només la crida al push (`PushService.send_to_user`) era dins d'un `try`. El contracte de «`run` no llança mai», pensat per a la tasca del planificador, no cobria el `claim`, `recorded` ni `candidates_for`.

## Correcció

`run()` aïlla els errors per esdeveniment i per usuari (i el de `mark_failed`), els registra amb l'identificador i la classe de l'error i segueix; una cancel·lació no s'empassa. De pas, no carrega l'audiència d'un esdeveniment sense antelació possible (`ad9a02dc`, després del `test:` `0d51d245`).

## Test de regressió

`test_tg75_a_claim_that_raises_for_one_user_does_not_stop_the_others`, `test_tg75_candidates_that_raise_for_one_event_do_not_stop_the_next`, `test_tg75_a_recorded_that_raises_for_one_event_does_not_stop_the_next`, `test_tg75_a_mark_failed_that_raises_does_not_abort_the_run` i `test_tg75_a_cancellation_is_never_swallowed` (mateix fitxer).

## Lliçó

Cap de nova: en una tasca que no pot llançar, fer un test per a cada port que el servei crida (no només per al proveïdor extern) amb un doble que llança.
