---
titol: "TG-80: dos moderadors podien resoldre la mateixa denúncia i guanyava l'última"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-80"]
font: "Revisió del subagent reviewer-arquitectura sobre la PR 1 de TG-80 (feature/TG-80-denuncies-backend)"
fase: review
capa: infra
regressio: "backend/tests/integration/reports/test_report_repository.py::test_two_concurrent_resolutions_of_the_same_report_keep_the_first"
commit: "826404bf"
llico: cap
etiquetes: [error-testing]
---

# TG-80: dos moderadors podien resoldre la mateixa denúncia i guanyava l'última

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb dues resolucions simultànies de la mateixa denúncia pendent (una a `reviewed` i l'altra a `dismissed`), les dues tenien èxit i l'última sobreescrivia la primera en silenci. El criteri 7 de TG-80 demana 409 `REPORT_ALREADY_RESOLVED` si la denúncia ja no és pendent, i el log donava dues resolucions.

## Causa

`ReportService.resolve_report` llegeix la denúncia, la resol en memòria (`ContentReport.resolve()`) i la desa. L'`UPDATE` de `SqlContentReportRepository.update` filtrava només per `id`, així que la regla «només des de pendent» vivia al domini però no tenia cap garantia a la BD. Els tests de domini, servei i API eren seqüencials i no la podien veure. Per al criteri 3 sí que hi havia un `UNIQUE` contra la cursa; aquí no hi havia res equivalent.

## Correcció

`UPDATE ... WHERE id = :id AND status = 'pending'`. Si no actualitza cap fila, es mira si la denúncia existeix: `ConflictError(REPORT_ALREADY_RESOLVED)` si existeix i `NotFoundError(REPORT_NOT_FOUND)` si no. El contracte queda escrit al docstring del port `ContentReportRepository.update`.

## Test de regressió

`backend/tests/integration/reports/test_report_repository.py`: `test_two_concurrent_resolutions_of_the_same_report_keep_the_first`, `test_update_of_an_already_resolved_report_is_a_conflict` i `test_update_of_a_report_that_was_never_added_is_not_found`. Al servei, `tests/unit/application/reports/test_report_service.py::test_resolve_report_lets_the_conflict_of_a_lost_race_through`.

## Lliçó

Primera vegada que passa: no canvia cap skill. Si es repeteix una transició d'estat desada sense condició d'estat a la BD, caldrà afegir-ho a `backend-adaptador` com a punt obligatori: tota regla «només des de l'estat X» s'ha de poder garantir a l'`UPDATE` o amb un `UNIQUE`, i s'ha de provar amb `asyncio.gather`.
