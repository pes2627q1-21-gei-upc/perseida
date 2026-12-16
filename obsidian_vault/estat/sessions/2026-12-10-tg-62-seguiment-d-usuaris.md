---
titol: "Sessió 2026-12-10: seguiment i deixar de seguir usuaris (TG-62)"
tipus: sessio
estat: vigent
data: "2026-12-10"
us: ["TG-62"]
font: "Implementació de la US TG-62 amb la skill implementar-us (09 i 10/12/2026)"
etiquetes: [sessio, sprint-3, seguiment, offline, frontend, backend]
---

# Sessió 2026-12-10 · Seguiment d'usuaris (TG-62)

## Objectiu

Portar TG-62 de cap a cap: seguir i deixar de seguir des de qualsevol lloc on es veu un usuari, integrat amb la cua offline de TG-66. Decisions a [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]].

## Què s'ha fet

- **Stack de 6 PR** apilades sobre `develop`, en TDD estricte (`test:` en vermell abans de cada `feat:`): 1 domini i taula `follows` (#287), 2 servei, API i fites (#288), 3 cua offline i dades (#289), 4a botó i perfil públic (#291), 4b targeta ràpida (#292) i 5 perfil propi, llistes i vault.
- **Backend:** taula `follows`, bloqueig que esborra seguiments, endpoints i errors catalogats, comptadors al perfil públic i progrés real de les fites.
- **Frontend:** `supersede` al motor de la cua, conjunt de seguits persistent, `FollowButton`, targeta ràpida a tots els `UserName` i llistes de seguidors i seguits.
- **Verificació visual** a la web amb l'entorn E2E ([[proves-e2e]]) i l'inici de sessió de prova: seguir, comptador i confirmació en deixar de seguir.

## Revisió Opus (6 revisors)

Revisió de l'stack amb sis revisors independents (backend, cua, frontend, accessibilitat, infra i proves). Troballes aplicades en commits atòmics amb TDD (`test:` en vermell abans del `fix:`):

- **Backend:** índexs compostos keyset `(followed_id, created_at DESC, id DESC)` i `(follower_id, created_at DESC, id DESC)` en lloc de `ix_follows_followed_id`; `lock_pair` a `infrastructure/persistence/locks.py`; `ensure_followable` amb primitius i port `FollowAccounts` amb el contracte d'import-linter «follows no importa altres features»; `limit < 1` dona `ValueError` i una FK inexistent `USER_NOT_FOUND`; perfil públic amb una sola `SELECT` (`profile_stats`) i una sola cerca de sessió (`get_public_profile_for_viewer`); tope de 5000 ids a `/me/following/ids`; 404 i 422 documentats a les llistes.
- **Infra:** límit de peticions de `POST` i `DELETE /follow` per IP a nginx (zona `follow_per_ip`, 10 r/s, ràfega de 100, 429 `RATE_LIMITED` en problem+json).
- **Cua:** `enqueue` serialitzat, `scope` de mutació `follow:<id>`, superposició de les files `follow.set` en espera a la lectura d'ids (`followOverlay`, `usePendingFollowIds`), cua sempre amb `supersede` si hi ha una fila no fallida, bloquejar descarta les files de l'usuari bloquejat, clau `counts` per usuari, textos `follow_set_follow` i `follow_set_unfollow`.
- **UI:** botó amb focus tornat i sense `selected`; «Deixa de seguir» i notes dins `GlassPanel` (contrast a posta); `isUnavailable` amb reintent; targeta ràpida amb àrees segures, scroll i `ToastHost` dins el `Modal`; `UserName` com a botó amb `follows.card.openHint`; un error final deixa només «Tanca»; comptadors del perfil públic enllaçats a `/follows/[id]`; llistes amb l'error de pàgina següent al peu i peu fora de línia; invalidació de `['follows','list']`; pestanya sincronitzada a l'adreça; fila pròpia sense botó.
- El commit `b12d85b98` (`fix` sense test previ) no es reescriu: queda documentat aquí.

## Decisions

Recollides a l'apartat «Negatives (assumides)» de [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]]: una persona bloquejada veu les llistes i els comptadors de qui l'ha bloquejat; el seguiment cap a un compte suspès o bandejat s'oculta; els comptadors no se superposen amb la cua; el focus tornat a l'origen no s'ha provat en dispositiu; a Android el toast dins del `Modal` no es pot descartar tocant-lo i s'esvaeix als 4 s.

## Resultats de mutació

- Frontend (Stryker, llindar 70 %): PR #289 77,27 %, #291 92,25 %, #292 92,50 %, #294 82,38 %.
- Backend (mutmut, domini de `follows`): 90,32 % a la PR 1.

## Errors trobats

- [[2026-12-09-tg-62-segon-toc-al-mateix-tick-envia-dues-peticions]]
- [[2026-12-09-tg-62-ci-ruff-i-tsc-diferents-del-local]]
- [[2026-12-09-tg-62-sonar-s5863-comparar-dues-crides-a-la-mateixa-expressio]]
- [[2026-12-10-tg-62-stryker-69-per-cent-a-follow-button]]
- [[2026-12-10-tg-62-espia-de-settimeout-sense-restaurar-trenca-stryker]]
- [[2026-12-10-tg-62-l-ultima-guanya-amb-cua-i-enviament-directe-barrejats]]
- [[2026-12-10-tg-62-cursa-d-enqueue-no-atomica]]
- [[2026-12-10-tg-62-anell-sense-geometria-amb-stryker-disable]]
- [[2026-12-10-tg-62-toasts-i-modal-natiu]]
- [[2026-12-10-tg-62-refactor-que-canviava-comportament-amb-el-test-despres]]
- [[2026-12-10-tg-62-rebase-d-un-stack-amb-conflictes-i-crlf]]
- [[2026-12-10-tg-62-test-flaky-de-usefollowlist-i-el-dry-run-de-stryker]]

## Notes canviades

[[api]], [[model-de-domini]], [[frontend]], [[0011-client-offline-sqlite-last-write-wins]] (enllaç corregit a ADR-0046).

## Pendent

- **No verificat:** l'òrbita del satèl·lit i els hàptics, el mode fora de línia en dispositiu (web i Android), el focus de la targeta ràpida, els marges de les àrees segures, el contrast a la posta amb la mesura i la validació visual de la targeta de vidre al dia i a la posta.
- Revisió d'una persona que no sigui l'autora i fusió de l'stack.
