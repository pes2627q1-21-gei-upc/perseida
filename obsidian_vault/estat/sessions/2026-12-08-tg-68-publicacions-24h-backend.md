---
titol: "Sessió 2026-12-07/08: backend de les publicacions de 24 h (TG-68)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-68"]
font: "TG-68, tasques #836 a #841 i #843; decisions de la persona responsable (07/12/2026 i 08/12/2026); revisió de reviewer-arquitectura (08/12/2026); branca feature/TG-68-Publicacions-de-24-hores-backend"
etiquetes: [sessio, sprint-3, publicacions, stories, imatges, planificador]
---

# Sessió 2026-12-07/08 · Backend de les publicacions de 24 h (TG-68)

## Objectiu

Portar el backend de TG-68 (fotos efímeres de 24 h sota un esdeveniment) amb TDD estricte, una tasca cada cop: domini, persistència, servei, purga programada i API. La moderació real (#839, bloquejada per TG-81) i l'app (#842) queden per a PR posteriors.

## Què s'ha fet

- **#836 Domini:** `EventStory`, `StoryAuthor`, `StoryStatus` i els ports a `app/domain/stories/`, amb rellotge injectat. Mutation testing: 23 de 23 mutants morts.
- **#837 Persistència:** taula `event_stories`, migració `d3d845ee2cb0` i `SqlStoryRepository`, amb tests d'integració contra PostgreSQL. La migració penja de la de TG-741 (`a4d81c6e7f20`, el head de `develop` del 10/12/2026) després del merge.
- **#838 Servei:** les regles d'imatge passen a `app/domain/shared/images.py` (refactor), `LocalImageStore(root, folder)`, `StoryService` (crear, llistar i esborrar), el codi `FORBIDDEN` a `app/application/shared/error_codes.py` i el contracte d'import-linter de `stories`.
- **#840 Purga:** `purge_expired()`, la tasca `stories-purge` a `register_jobs`, `STORIES_PURGE_INTERVAL_SECONDS` (900 s) a les plantilles d'entorn i als README, `StoriesSettings`, `get_stories_settings` i `build_story_service`.
- **#841 API:** `POST` i `GET /api/events/{event_id}/stories` i `DELETE /api/stories/{story_id}`, el provider i l'OpenAPI regenerat (`openapi.json` i `schema.d.ts`). Després de la revisió: una part `image` repetida dona 422, com a `posts`, i el 400 del `POST` queda documentat.
- **Review de la PR #276 (TG-843):** índex sobre `expires_at` i purga per lots, i la purga també esborra els fitxers orfes que deixa el `CASCADE` en esborrar un esdeveniment o un compte (marge d'1 h sobre les 24 h). Hi va un test de cada pas abans del codi.
- **Revisió d'arquitectura:** cap troballa crítica. L'única alta eren les dues heads d'Alembic, ja corregida. La suite completa sobre el codi fusionat passa (5487 tests, cobertura del 99 %).
- Proves en local amb dos contenidors temporals de test (PostGIS i Redis amb les credencials públiques de la CI), mai amb `perseida-db`.

## Decisions preses

Totes de la persona responsable:

- La moderació va a part (#839). Les publicacions neixen `pending` i, fins aleshores, només les veu l'autora.
- `StoryStatus` és un enum propi de `stories`, provisional fins al `ModerationStatus` compartit de TG-81.
- Límit de creació de 10 publicacions cada 60 s per usuària. L'esborrat no té límit.
- Tot el backend va en una sola PR, i el `GET` respon `{"stories": [...]}`.
- La llista no es pagina. La purga va per lots i té índex propi sobre `expires_at` (review de la PR #276, migració `a7c41e9b3d52`); la justificació de la resta és a [[model-de-domini#Publicacions de 24 h (implementat al backend)]].
- Els fitxers orfes per `CASCADE` es tanquen a la mateixa PR (decisió de la persona responsable, 10/12/2026), en lloc de quedar com a deute.
- Els ajudants copiats del router de `posts` esperen l'informe de Sonar: només s'extreuen si la duplicació passa del 3 %.
- Textos de `STORY_NOT_FOUND`: «Aquesta foto ja no està disponible.» (i les traduccions al catàleg).

No cal cap ADR nova.

## Canvis al vault

- [[model-de-domini]], [[api]], [[backend-hexagonal]] i [[moderation]].
- Catàleg d'errors de la skill `gestio-errors` (`STORY_NOT_FOUND` i l'origen `stories` a `FORBIDDEN`).
- Errors registrats:
  - [[2026-12-07-tg-837-mypy-i-table-de-sqlmodel]]
  - [[2026-12-07-tg-840-suite-retinguda-per-grep]]
  - [[2026-12-07-tg-840-fitxer-crlf-reescrit]]
  - [[2026-12-08-tg-841-tests-multipart-ambigus]]
  - [[2026-12-08-tg-841-mypy-i-metadata-d-annotated]]
  - [[2026-12-08-tg-68-401-intermitent-a-reports-i-xat]] (oberta)
  - [[2026-12-08-tg-68-dues-heads-i-bd-de-test-antigues]] (lliçó obligatòria)

## Pendent / següents passos

- [ ] Obrir la PR cap a `develop` i revisar l'informe de Sonar (duplicació del router).
- [ ] Decidir si es neteja l'historial (commit `399cb545` duplicat de TG-837 i merge) abans de la PR.
- [ ] #839: encuar les fotos a la cua de TG-81 quan es fusioni, i substituir `StoryStatus` pel `ModerationStatus` compartit.
- [ ] #842: l'app (fila de miniatures, visor, pujada i estats).
- [ ] Test de la part repetida a `posts`, que no en té.
- [ ] Seguir el 401 intermitent de reports i xat.

## US de Taiga

- TG-68 (tasques #836, #837, #838, #840, #841 i #843)
