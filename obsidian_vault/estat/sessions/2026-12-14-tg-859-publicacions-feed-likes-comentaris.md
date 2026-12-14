---
titol: "Sessió 2026-12-14 · TG-859 publicacions al feed general, m'agrada i comentaris"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-859"]
font: "US #859 de Taiga, subtasques #897–#901"
etiquetes: [sessio, backend, posts, feed, interaccions]
---

# Sessió 2026-12-14 · TG-859 publicacions al feed general, m'agrada i comentaris

## Objectiu

Implementar al backend el feed general de publicacions (amb vinculació opcional a un esdeveniment), els m'agrada i els comentaris de text pla de la US TG-859 (subtasques #897–#901), i actualitzar el contracte OpenAPI i la documentació del vault.

## Què s'ha fet

- US `#859` completada a través de les subtasques `#897–#901` seguint TDD estricte (tests en vermell abans de la implementació).
- Domini i persistència: `posts.event_id` fet opcional (`0..1`, amb `PostEventTag { id, title }`), índex `ix_posts_created_at_id`, i noves taules `post_likes` (`PostLikeRow`) i `post_comments` (`PostComment` / `PostCommentRow`) a la migració `f8b4e2a1c9d3`.
- API REST: nous endpoints `POST /api/posts`, `GET /api/posts`, `POST /api/posts/{post_id}/like`, `DELETE /api/posts/{post_id}/like`, `POST /api/posts/{post_id}/comments`, `GET /api/posts/{post_id}/comments` i `DELETE /api/posts/{post_id}/comments/{comment_id}`, i ampliació de `PostResponse` amb `event`, `likes_count`, `liked_by_me` i `comments_count`.
- Qualitat i contractes verificats:
  - Revisió de `reviewer-arquitectura` amb 0 troballes obertes.
  - Mutation testing (`mutmut`) al 90,51 %.
  - Cobertura de codi nou (`diff-cover`) ≥ 90 %.
  - Especificació OpenAPI regenerada i catàleg de codis d'error sincronitzat.
- Documentació del vault actualitzada (tasca `#901`).

## Decisions preses

Decisions acordades amb la persona responsable (sense ADR nova; segueixen [[0018-errors-rfc-9457-amb-codis-estables|ADR-0018]], [[0023-convencions-del-model-de-dades|ADR-0023]] i [[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]):

- **Estimació (8 punts):** els m'agrada i els comentaris no existien prèviament al backend, així que la US s'ha dimensionat en 8 punts.
- **Comentaris:** text pla d'1 a 500 caràcters netejat amb `clean_user_text`, sense moderació asíncrona ni edició (només creació, llistat paginat i esborrat per part de l'autora).
- **Forma de `PostResponse`:** afegeix `event: { id, title } | null` i els comptadors estil Instagram (`likes_count`, `liked_by_me`, `comments_count`).
- **Estratègia de PR:** una sola PR per optimitzar el temps d'execució de la CI.

## Canvis al vault

- [[model-de-domini]] (`obsidian_vault/arquitectura/model-de-domini.md`): actualitzada la secció de `Post` (`event_id` opcional `0..1`, `PostEventTag`) i documentades les taules/entitats `post_likes` i `post_comments`.
- [[api]] (`obsidian_vault/arquitectura/components/api.md`): documentats els nous endpoints de TG-859, els camps nous de `PostResponse`, sessió obligatòria, visibilitat de moderació, rate limiting d'escriptura i RFC 9457.

## CI en vermell després de les reviews (PR #319)

- Els jobs `backend`, `e2e-admin` i `sonar` fallaven per dos heads d'Alembic després que `develop` rebés TG-862: vegeu [[2026-12-14-tg-859-dos-heads-en-avancar-develop]].
- S'ha fusionat `origin/develop` a la branca i `f8b4e2a1c9d3` penja ara de `e4b7c2d9f150`.
- Verificat en local: `ruff`, `mypy`, `lint-imports`, `bandit`, 7312 tests (cobertura 99,49 %), `diff-cover` 98 %, `mutmut` 90,51 %, Playwright d'admin 10/10 i `pnpm typecheck`.

## Pendent / següents passos

- [x] Obrir la PR cap a `develop` i sol·licitar revisió d'una altra persona.
- [ ] Verificar la CI i SonarQube en verd.
- [ ] Fusionar la PR a `develop`.
- [ ] Tancar la US TG-859 i les subtasques `#897–#901` a Taiga.

## US de Taiga

- TG-859 (subtasques #897, #898, #899, #900, #901)
