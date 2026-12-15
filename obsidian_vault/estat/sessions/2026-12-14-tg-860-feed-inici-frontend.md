---
titol: "Sessió 2026-12-14 · TG-860 feed de publicacions a l'inici (frontend)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-860"]
font: "US #860 de Taiga, subtasques #909–#913"
etiquetes: [sessio, frontend, posts, feed, interaccions]
---

# Sessió 2026-12-14 · TG-860 feed de publicacions a l'inici (frontend)

## Objectiu

Implementar al frontend la pantalla d'inici amb el feed general de publicacions, la targeta destacada de l'APOD, els m'agrada optimistes, els comentaris en modal i la creació de publicacions de la US TG-860 (subtasques #909–#913), i actualitzar la documentació del vault.

## Què s'ha fet

- US `#860` completada a través de les subtasques `#909–#913` seguint TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]), l'estètica «Frutiger Cosmo · Cel viu» ([[0020-frontend-expo-router-i-estetica-frutiger-cosmo|ADR-0020]]) i accessibilitat WCAG 2.2 AA.
- Divisió en una pila de 3 PRs apilades per mantenir Stryker ≤ 400 mutants per PR:
  1. `feature/TG-860-feed-api-hooks`: capa d'API (`api/feed.ts`) i hooks de TanStack Query (`hooks/useFeed.ts`: `useFeedPosts`, `useCreateFeedPost`, `useToggleLike` optimista amb *rollback*, `usePostComments`, `useCreateComment`, `useDeleteComment`), i traduccions `feed.*` i `errors.COMMENT_*` en `ca`/`es`/`en`.
  2. `feature/TG-860-feed-components`: components `ApodFeedCard`, `FeedPostCard` (vidre pla sense blur per fila, etiqueta clicable cap a `/events/[id]`, likes i comentaris en posts aprovats, `ModerationNote` per a l'autora), `PostCommentsModal` i `NewPostModal`.
  3. `feature/TG-860-home-feed-screen`: pantalla `HomeFeedScreen` (scroll infinit, peu d'error sense tapar la llista, `useTabBarInset()`), connexió a `src/app/(app)/index.tsx` i reubicació d'accessos de l'inici temporal («Les meves sortides» a `ProfileScreen.tsx`; `/quiz` ja és a la pantalla de Fites de TG-861).
- Actualització del vault d'Obsidian (tasca `#913`).

## Decisions preses

Decisions acordades amb la persona responsable (sense ADR nova; alineades amb [[0020-frontend-expo-router-i-estetica-frutiger-cosmo|ADR-0020]] i [[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]):

- **Reubicació d'accessos de l'inici temporal:** `/quiz` s'obre des de la pantalla de Fites (TG-861, ja a `develop`; TG-860 no toca `gamification.tsx`) i «Les meves sortides» (`/outings`) passa a `ProfileScreen.tsx`; `/map` es manté a Esdeveniments i `LogoutButton` a Perfil.
- **Comentaris en modal de vidre:** els comentaris d'una publicació s'obren a `PostCommentsModal` (vidre) en lloc d'expandir-se dins la fila del feed.
- **Targeta APOD destacada:** `ApodFeedCard` encapçala el feed com a «Imatge del dia» amb vora `brand`, navegació a `/apod` i degradació elegant si l'APOD falla.
- **Pila de 3 PRs apilades:** s'ha dividit la implementació en 3 branques seqüencials (`feature/TG-860-feed-api-hooks` → `feature/TG-860-feed-components` → `feature/TG-860-home-feed-screen`) per no superar el llindar de 400 mutants de Stryker per PR.

## Canvis al vault

- [[frontend]] (`obsidian_vault/arquitectura/frontend.md`): actualitzats el frontmatter (`data`, `us`, `font`) i la taula de pestanyes (`index` → `HomeFeedScreen`), i afegida la secció `## Feed de publicacions a l'inici (TG-860)`.

## Pendent / següents passos

- [ ] Pujar les 3 branques (`feature/TG-860-feed-api-hooks`, `feature/TG-860-feed-components`, `feature/TG-860-home-feed-screen`).
- [ ] Obrir la pila de 3 PRs apilades (la primera cap a `develop` i les següents cap a la branca anterior).
- [ ] Verificar CI, Stryker i SonarQube en verd a cada PR.
- [ ] Passar revisió d'una altra persona i fusionar les PRs en ordre.
- [ ] Tancar la US TG-860 i les subtasques `#909–#913` a Taiga.

## US de Taiga

- TG-860 (subtasques #909, #910, #911, #912, #913)
