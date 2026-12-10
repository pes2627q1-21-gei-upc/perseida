---
titol: "Les files de moderation_review quedaven sense netejar als tests d'integració"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-812"]
font: "TG-812, tasca 1/5 (#844); branca feature/TG-812-moderation-review-domain, després del verd del cicle C (be4c0ebd)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/isolation.py (control _preexisting_data_is_kept, que ara compta moderation_review)"
commit: "5b644807"
llico: cap
etiquetes: [error-testing, moderacio, aillament]
---

# Les files de `moderation_review` quedaven sense netejar als tests d'integració

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després del verd del cicle C (commit `be4c0ebd`), en afegir `moderation_review` a `COUNTS` de `backend/tests/integration/isolation.py`, el control d'aïllament `_preexisting_data_is_kept` fallava en acabar:

- `tests/integration/moderation/test_moderated_content.py` (3 i 5 files de més);
- `tests/integration/moderation/test_moderation_worker_e2e.py` (2 files de més).

Per arrossegament també fallava `test_quiz_api.py` quan li tocava el mateix worker.

## Causa

El cicle C fa que l'`apply` dels adaptadors de contingut (`SqlModeratedPosts` i `SqlModeratedMessages`) escrigui a `moderation_review` quan el contingut queda `in_review`. Aquesta taula no té FK al contingut (com `moderation_queue`), així que esborrar el contingut no n'esborra les files. Les fixtures `env` dels dos mòduls de TG-81 netejaven `moderation_queue` amb `queued_rows_removed`, però res netejava `moderation_review`.

## Correcció

Helper nou `reviewed_rows_removed()` a `backend/tests/integration/moderation_queue_cleanup.py`, amb el mateix patró que `queued_rows_removed` (amb `to_regclass`), i usat a les fixtures `env` de `test_moderated_content.py` i `test_moderation_worker_e2e.py` (commit `5b644807`).

## Test de regressió

El mateix control `_preexisting_data_is_kept` de `backend/tests/integration/isolation.py`, que ara compta `moderation_review`. La suite d'integració amb `-n 4` passa sencera: 1884 verds.

## Lliçó

Cap canvi de skill: és la primera vegada que es registra aquesta causa. Una taula nova sense FK al contingut s'afegeix a `COUNTS` en el mateix cicle que la crea, i es revisen les fixtures que fan servir el codi que hi escriu. Vegeu les regles d'aïllament a [[testing#Ordre aleatori i paral·lelisme (TG-362)]].

Errors semblants, però amb una altra causa: [[2026-12-08-tg-812-enum-nou-trencava-tests-openapi]] (un canvi del verd trencava tests d'integració que no es van passar fins al cicle C).
