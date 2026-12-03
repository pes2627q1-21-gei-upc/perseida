---
titol: "Sessió 2026-12-03: rebase del stack TG-75 i cadena Alembic"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-75"]
font: "Stack #208 (PR #206, #207, #209 i #210); origin/develop 58a079c4; Taiga tasca #777"
etiquetes: [sessio, pr, migracions, rebase, stack]
---

# Sessió 2026-12-03 · rebase del stack TG-75 i cadena Alembic

## Objectiu

Assegurar que les quatre PR del stack #208 es puguin integrar en ordre sobre l'`origin/develop` actual, sense conflictes ni múltiples caps d'Alembic.

## Què s'ha fet

- Confirmat amb `gh stack view --json` que el stack conté, en ordre, les PR #206, #207, #209 i #210.
- Rebasades les quatre branques sobre `origin/develop` (`58a079c4`). El rebase ha acabat sense conflictes de codi; s'han conciliat les metadades i les seccions concurrents de TG-80 i TG-75 a `model-de-domini.md`, `components/api.md` i `frontend.md`.
- La migració de recordatoris `e5a2c8f1b7d3` tenia `down_revision=c9a4e7d1b538`, al mateix nivell que la migració de denúncies `b7f4a2c9e815`, i això generava dos heads. Afegida una prova que ho reproduïa en vermell i s'ha encadenat la migració de recordatoris després de `b7f4a2c9e815`.
- Actualitzats els hashes dels commits citats a 17 notes d'error i de sessió; tots els commits citats són ancestres del head actual de `feature/TG-75-vault`.
- Pujats els quatre heads de l'stack. `gh stack view --json` mostra `needsRebase: false` a totes quatre; l'API de GitHub indica `mergeable: true`.
- Publicat el resum de rebase i validació a cadascuna de les quatre PR ([#206](https://github.com/pes2627q1-21-gei-upc/perseida/pull/206#issuecomment-7377097853), [#207](https://github.com/pes2627q1-21-gei-upc/perseida/pull/207#issuecomment-7377098545), [#209](https://github.com/pes2627q1-21-gei-upc/perseida/pull/209#issuecomment-7377099464), [#210](https://github.com/pes2627q1-21-gei-upc/perseida/pull/210#issuecomment-7377100198)). Sol·licitada una nova revisió d'@manelav a totes quatre; @raquelrubiosuarez ja constava com a revisora sol·licitada.

## Validació

- La prova de la nova relació de migracions i `test_alembic_has_single_head` passen; `uv run alembic heads` mostra un únic head.
- `test_every_revision_can_be_undone` passa contra un contenidor PostGIS efímer: cada revisió completa el cicle `upgrade → downgrade → upgrade` i el contenidor s'ha aturat en acabar.
- La CI dels quatre heads s'ha tornat a executar. #206: backend, Sonar/Quality Gate i build de la imatge passen; frontend i proxy se salten. #207: backend, frontend, Sonar/Quality Gate i build passen; proxy se salta. #209: frontend (incloent Jest i Stryker, 29 min 53 s), Sonar/Quality Gate i `check` passen; backend i proxy se salten. #210: backend, Sonar/Quality Gate i build passen; frontend i proxy se salten.

## Decisions

- La migració de recordatoris depèn de la migració més recent ja incorporada a `develop`, perquè l'historial continuï sent lineal quan es fusioni la PR #206.

## Pendent

- Obtenir l'aprovació requerida a cadascuna de les quatre PR i fer el squash and merge en ordre.
- Continua pendent la comprovació manual de la push de prova en un dispositiu Android real indicada per TG-75.

## US de Taiga

- TG-75 (tasca #777)
---
