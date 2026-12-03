---
titol: "Sessió 2026-12-03: rebase del stack TG-75 i cadena Alembic"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-75"]
font: "Stack #208 (PR #206, #207, #209 i #210); origin/develop 8f1f5abf; Taiga tasca #777"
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
- En la primera publicació, `gh stack view --json` i GitHub mostraven `needsRebase: false` i `mergeable: true` a les quatre PR.
- `origin/develop` va avançar fins a `8f1f5abf` amb TG-79. S'ha rebasat de nou tot el stack sobre aquest head; l'únic conflicte ha estat a `components/api.md`, i s'han conservat tant «Supervisió del panell (TG-79)» com «Recordatoris d'esdeveniments (TG-75)». Els hashes de les notes s'han tornat a actualitzar.
- Publicat el resum de rebase i validació a cadascuna de les quatre PR ([#206](https://github.com/pes2627q1-21-gei-upc/perseida/pull/206#issuecomment-7377097853), [#207](https://github.com/pes2627q1-21-gei-upc/perseida/pull/207#issuecomment-7377098545), [#209](https://github.com/pes2627q1-21-gei-upc/perseida/pull/209#issuecomment-7377099464), [#210](https://github.com/pes2627q1-21-gei-upc/perseida/pull/210#issuecomment-7377100198)). Sol·licitada una nova revisió d'@manelav a totes quatre; @raquelrubiosuarez ja constava com a revisora sol·licitada.

## Validació

- La prova de la nova relació de migracions i `test_alembic_has_single_head` passen; `uv run alembic heads` mostra un únic head.
- Sobre l'últim `origin/develop` (`8f1f5abf`), han passat la prova de dependència, `test_alembic_has_single_head` i `test_every_revision_can_be_undone` contra un contenidor PostGIS efímer: les tres proves passen i cada revisió completa el cicle `upgrade → downgrade → upgrade`.
- La CI dels heads basats en `58a079c4` havia passat. La nova publicació sobre `8f1f5abf` i els seus checks encara queden pendents.

## Decisions

- La migració de recordatoris depèn de la migració més recent ja incorporada a `develop`, perquè l'historial continuï sent lineal quan es fusioni la PR #206.

## Pendent

- Publicar els quatre heads rebasats sobre `8f1f5abf`, esperar la CI i tornar a demanar revisió.
- Obtenir l'aprovació requerida a cadascuna de les quatre PR i fer el squash and merge en ordre.
- Continua pendent la comprovació manual de la push de prova en un dispositiu Android real indicada per TG-75.

## US de Taiga

- TG-75 (tasca #777)
---
