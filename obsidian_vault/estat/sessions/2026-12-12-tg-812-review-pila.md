---
titol: "TG-812: revisió de la pila de moderació (#278–#303)"
tipus: sessio
estat: vigent
data: "2026-12-12"
us: ["TG-812"]
font: "Review de @manelav a les PR #278, #300, #301, #302 i #303"
etiquetes: [sessio, moderacio, review, stack]
---

# Sessió 12/12/2026 · TG-812, revisió de la pila (#278–#303)

## Objectiu

Atendre els comentaris de review de `@manelav` a tota la pila de [[TG-812]] (`#278` → `#303`), aplicant cada canvi a la capa corresponent amb TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]), reapilant les branques superiors i actualitzant la documentació del vault.

## Què s'ha fet

- **PR #278 (`feature/TG-812-moderation-review-domain`, #844):** verificat que no calien canvis de codi; redactada la resposta aclarint l'adaptació del rebase de `SqlModeratedStories.apply` (`cc028a42`).
- **PR #300 (`feature/TG-812-moderation-review-api`, #845):**
  - Afegit `ReviewableKind` (`chat_message`, `direct_message`, `post`) a `GET /api/admin/moderation-reviews` perquè `content_type=story` retorni `422 VALIDATION_ERROR`, i protegit `SqlModerationReviews.page` contra `union_all()` buit.
  - Afegida guarda d'estat de moderació a `SqlPostRepository.update` perquè una edició concurrent no desfaci una resolució de moderació (`StaleWriteError`).
  - Exposat `image_url` a `ModerationReviewResponse` (només per a publicacions noves amb imatge; `null` en edicions i xats) i regenerats `openapi.json` i `schema.d.ts`.
- **PR #301 (`feature/TG-812-moderation-review-client`, #846):** reapilada sobre `#300` i afegit test de regressió a `EventPosts.moderation.test.tsx` per a `pending_revision: undefined` (`37ac32fc`).
- **PR #302 (`feature/TG-812-moderation-review-panel`, #847):** reapilada sobre `#301`, actualitzat `ModerationContentKind` a `ReviewableKind` i afegida la visualització accessible de `image_url` a `ModerationRow` amb i18n `ca`/`es`/`en`.
- **PR #303 (`feature/TG-812-moderation-review-docs`, #848):** reapilada sobre `#302` i actualitzats [[frontend]], [[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049]] i [[api]] per reflectir `rejected`, l'ordre de `withVerdicts`, el muntatge del listener i `image_url`.

## Decisions preses

- **Imatges a publicacions marcades ([[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049]], punt 6):** `story` queda fora (`422 VALIDATION_ERROR` amb `ReviewableKind`), però les publicacions noves amb imatge exposen `image_url` a la cua perquè el moderador no aprovi a cegues.

## Canvis al vault

- [[frontend]]
- [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]]
- [[api]]
- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Revisar i executar les ordres de `git push --force-with-lease` i publicar les respostes a les PR `#278`, `#300`, `#301`, `#302` i `#303`.
- [ ] Esperar l'aprovació i fusionar la pila a `develop`.

## US de Taiga

- TG-812 (tasques `#844`–`#848`)
