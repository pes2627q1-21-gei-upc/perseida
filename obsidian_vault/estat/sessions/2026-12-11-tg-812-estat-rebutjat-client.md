---
titol: "TG-812: estat rebutjat al client de l'autora (3/5)"
tipus: sessio
estat: vigent
data: "2026-12-11"
us: ["TG-812"]
font: "US TG-812, tasca #846; branca feature/TG-812-moderation-review-client, apilada sobre feature/TG-812-moderation-review-api"
etiquetes: [sessio, moderacio, frontend]
---

# Sessió 11/12/2026 · TG-812, estat rebutjat al client de l'autora (3/5)

## Objectiu

Completar la tasca 3/5 (#846) de [[TG-812]] sobre `feature/TG-812-moderation-review-client` (apilada sobre `feature/TG-812-moderation-review-api`): l'autora veu «Rebutjat» a publicacions, edicions i xats, no se li ofereix editar una publicació rebutjada, es deixa d'escoltar el socket quan ja s'ha rebutjat i s'afegeixen els textos `POST_REJECTED` a `ca`/`es`/`en`.

## Què s'ha fet

- **Taiga:** mogut `#845` a `Ready for test` i `#846` a `In progress`; el bloc duplicat `#813..#818` el suprimeix la persona responsable a la web de Taiga.
- **TDD (vermell → verd → review):**
  - `0b79061e` (`test:`): tests en vermell a `PostItem.moderation.test.tsx` i `EventPosts.moderation.test.tsx` (publicació rebutjada amaga «Edita» i manté «Esborra»; edició rebutjada manté «Edita»; `EventPosts` no obre socket per a `rejected` i l'allibera en passar a `rejected`).
  - `208fcd55` (`feat:`): `canEdit = post.moderation_status !== 'rejected'` a `PostItem.tsx`; `waitsForVerdict` acotat a `pending`/`in_review` a `EventPosts.tsx`; `POST_REJECTED` amb els textos aprovats de `cataleg-codis.md` a `frontend/locales/{ca,es,en}.json`.
  - `6e48ba15` (`test:`): `ownerKnown` a `EventPosts.moderation.test.tsx` espera «Esborra» (perquè «Edita» s'amaga en rebutjades).
  - `83b9ac79` (`test:`) i `c5b63500` (`fix:`): cobertura de `'rejected'` a `MessageBubble.moderation.test.tsx`, asercions d'edició d'una revisió rebutjada i `expectNoStatus()` a `PostItem.moderation.test.tsx`, i guarda `!= null` a `EventPosts.tsx` arran de la review.

## Decisions preses

Cap decisió d'arquitectura nova (reutilitza `ModerationNote`, `moderationStatus.ts` i `chatCache.ts` de la 1/5).

## Verificació

- `pnpm test src/features/posts/components/PostItem.moderation.test.tsx src/features/posts/components/EventPosts.moderation.test.tsx src/features/chat/components/MessageBubble.moderation.test.tsx src/shared/i18n/ --ci`: **7 suites, 106 passed**.
- `pnpm lint` i `pnpm typecheck`: **verds**.
- `node scripts/run-stryker-diff.mjs --base-branch feature/TG-812-moderation-review-api`: **100,00 %** (28/28 mutants morts a `PostItem.tsx` i `EventPosts.tsx`).
- `reviewer-arquitectura`: **aprovable** (0 crítiques, 0 altes; la mitjana i les 3 baixes s'han resolt a `83b9ac79` i `c5b63500`).

## Canvis al vault

- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Push de `feature/TG-812-moderation-review-client` i obertura en borrador de la PR amb base `feature/TG-812-moderation-review-api`.
- [ ] Review d'una altra persona, CI verda i fusió a `develop`.
- [ ] 4/5 (#847): cua de revisió al panell d'administració.
- [ ] 5/5 (#848): ADR nova, actualització del vault i `privacy.html`.

## US de Taiga

- TG-812 (tasca #846)
