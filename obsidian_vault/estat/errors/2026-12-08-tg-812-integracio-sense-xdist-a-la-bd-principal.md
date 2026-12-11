---
titol: "Un test d'integració sense xdist va migrar i tocar la base de dades principal de l'entorn local"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-812"]
font: "TG-812, tasca 1/5 (#844); branca feature/TG-812-moderation-review-domain, vermell del cicle D (a53774a6)"
fase: roig-inesperat
capa: backend
regressio: "cap (error de procés; sense canvis de codi)"
commit: "a53774a6"
llico: cap
etiquetes: [error-testing, moderacio, alembic, migracions, pytest-xdist, entorn-local]
---

# Un test d'integració sense xdist va migrar i tocar la base de dades principal de l'entorn local

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Al cicle D (vermell, commit `a53774a6`), el subagent `qa-tester` va executar una vegada `backend/tests/integration/test_moderation_review_migration.py` sense `-n`. La suite va fer `downgrade`/`upgrade` sobre la base de dades `perseida` i la va deixar a la revisió `c5e8a1f3d927`, amb la taula `moderation_review` i 3 revisions obertes. També hi va poder inserir o esborrar files de test: hi van quedar, al xat, 2 missatges `approved` i 1 `in_review`, i a les publicacions, 4 `approved` i 1 `in_review`.

Aquesta base de dades és la principal de l'entorn local, la que una altra sessió feia servir per a la verificació manual de TG-101 i TG-81.

Ho va avisar el mateix subagent, i l'agent principal ho va confirmar: `alembic current` sobre `perseida` donava `c5e8a1f3d927`.

## Causa

`backend/tests/conftest.py` tria la base de dades de test a partir del worker de pytest-xdist (`perseida_gwN`). Sense xdist, el worker és `master` i la base de dades és la de `POSTGRES_DB` (`perseida`), la principal de l'entorn local, no una de test. Executar un test d'integració sense `-n` el fa treballar sobre aquesta base de dades. El comportament sense xdist ja és a [[testing#Ordre aleatori i paral·lelisme (TG-362)]], però no hi ha cap regla que prohibeixi la integració sense xdist en local.

## Correcció

Amb l'aprovació de la persona responsable, `alembic downgrade a3f1c9d2b845` sobre `perseida`, comprovat després amb `alembic current`. No es va poder avisar la sessió de verificació manual perquè ja havia acabat; ho fa la persona.

Cap canvi de codi.

## Test de regressió

Cap: no hi ha cap canvi de codi i la prevenció és de procés. Es comprova a mà: després de cada suite d'integració, `alembic current` sobre `perseida` ha de donar la mateixa revisió que abans.

## Lliçó

Cap (primera vegada).

- Els tests d'integració s'executen sempre amb `-n 1` o més: cap pytest d'integració sense xdist.
- Després de cada suite, cal baixar les bases de dades dels workers a la revisió base i comprovar `alembic current` també sobre `perseida`.

Si es repeteix, la lliçó passa a la skill `testing-integracio` (i cal corregir la línia de [[testing#Ordre aleatori i paral·lelisme (TG-362)]] que diu que en local els tests van en sèrie per defecte) o a una guarda a `backend/tests/conftest.py` que no deixi executar la integració en el worker `master`.

Errors semblants, però amb una altra causa: [[2026-12-03-tg-96-bd-dels-workers-amb-la-migracio-d-una-altra-branca]] (les bases de dades dels workers es van quedar a la migració d'una altra branca). Vegeu també l'avís sobre el test de migracions a [[testing#Contracte, arquitectura i migracions (TG-360)]].
