---
titol: "TG-81: quarta passada de review i rebase de les capes 7/8 i 8/8"
tipus: sessio
estat: vigent
data: "2026-12-10"
us: ["TG-81"]
font: "US TG-81; reviews de raquelrubiosuarez a les PR #274 i #275 (10/12/2026) i el seu comentari a la #268; decisions de la persona responsable (10/12/2026)"
etiquetes: [sessio, moderacio, review, gitflow]
---

# Sessió 10/12/2026 · TG-81, quarta passada de review

## Objectiu

Atendre les reviews de les capes que quedaven obertes (7/8 i 8/8) i posar-les sobre `develop`, on les capes 1/8 a 6/8 ja són fusionades amb squash (fins a `f8c235b6`).

## Què s'ha fet

- **Rebase:** la 7/8 sobre `develop` i la 8/8 sobre la 7/8 nova.
- **7/8 (#274):** el veredicte recordat només fa avançar el missatge i no es poda, i `moderationStatus.ts` i `ModerationNote` passen a `src/shared/moderation`. Detall a [[2026-12-08-tg-81-estat-al-client]] i error a [[2026-12-10-tg-81-veredicte-podat-abans-de-la-lectura-antiga]].
- **8/8 (#275):**
  - [[0030-protocol-websocket-i-revocacio-per-pub-sub]]: «Ack amb dades» ja no diu que el servei modera i difon en desar.
  - [[model-de-domini]] i [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]: una edició que trepitja un veredicte no sempre s'encua; si l'autora tornava al text aprovat, la revisió es descarta (`Post.submit_edit`, observació de la review de la #268).
  - [[2026-12-08-tg-81-adr-i-dod]]: la numeració de l'ADR de la cua (0046, 0047 i 0048).
- **TalkBack (#274):** la persona responsable ha provat en un Android (Expo Go, pila E2E) que el pas a revisió s'anuncia dins la bombolla, i funciona.
- **SHA:** les notes d'error i les sessions de les capes 7/8 i 8/8 segueixen la història nova. Els de les capes 1/8 a 6/8 són els de les seves PR: no són a `develop`, que s'ha fusionat amb squash.

## Decisions preses

De la persona responsable (10/12/2026):

- Moure `moderationStatus.ts` i `ModerationNote` a `src/shared` a la 7/8, sense tasca de Taiga a part.
- Provar l'anunci amb TalkBack en un Android abans de respondre la review.
- Rebasar ara les dues capes.

## Canvis al vault

- [[0030-protocol-websocket-i-revocacio-per-pub-sub]], [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]] i [[model-de-domini]].
- [[2026-12-08-tg-81-adr-i-dod]], [[2026-12-10-tg-81-tercera-passada-de-review]] i [[2026-12-08-tg-81-pnpm-al-worktree-va-treure-babel-runtime]].

## Pendent / següents passos

- [ ] Pujar les dues branques, canviar la base de la #274 a `develop` i publicar les respostes i les descripcions.
- [ ] Rebasar l'stack de TG-812 sobre la nova punta de la 8/8. TG-812 afegeix `rejected` a `ModerationStatus`: haurà de donar-li un lloc a l'ordre d'estats de `chatCache.ts` i afegir-lo a `src/shared/moderation/moderationStatus.ts`.
- [ ] Cap release fins que les capes 7/8 i 8/8 siguin a `develop`.

## US de Taiga

- TG-81
