---
titol: "TG-81: persistència de la moderació i cua (2/8)"
tipus: sessio
estat: vigent
data: "2026-12-06"
us: ["TG-81"]
font: "US TG-81, tasca #708; branca feature/TG-81-moderation-persistence, apilada sobre feature/TG-81-moderation-domain (PR #255)"
etiquetes: [sessio, moderacio]
---

# Sessió 06/12/2026 · TG-81, persistència de la moderació (2/8)

## Objectiu

Desar i llegir l'estat de moderació dels missatges i les publicacions, la versió i la revisió pendent de les publicacions, i tenir una cua persistent de contingut per moderar, amb TDD. Criteris 6, 8 i 14 de la US.

## Què s'ha fet

- `Post.edit()` conserva estat, versió i revisió fins que la 3/8 el substitueixi.
- Migració `a3f1c9d2b845`: estat a `chat_messages`, `direct_messages` i `posts`; versió i revisió pendent a `posts`; taula `moderation_queue`.
- Els repositoris de xat, missatges directes i publicacions escriuen i llegeixen els camps de manera explícita (surten de `model_dump`). Es treuen els `default=None` provisionals de les taules.
- Port `ModerationQueue`, `ContentKind`, `QueueItem` i adaptador `SqlModerationQueue`.

## Decisions preses

Preses per la persona responsable (vegeu [[model-de-domini]]):

- Cua amb taula i repositori ja a la 2/8, sense FK ni còpia del text; `id` `bigint` per a l'ordre d'arribada.
- Revisió pendent de la publicació en dues columnes, amb `CHECK` que només existeixi si està aprovada.
- Les files existents queden `approved`; el valor per defecte de la BD és `pending`.
- Es fa tot encara que TG-66 (PR #238) toqui `Post`; qui fusioni segon ho resol.
- Després del review: sense índex addicional a la cua (la clau primària serveix `ORDER BY id`); el risc de l'`enqueue` (contingut `pending` sense fila a la cua) s'anota i la 4/8 el reconcilia; el downgrade queda documentat com a només per a desenvolupament.

Preses per l'agent principal i comunicades: el veredicte condicionat a la versió va a la 4/8 (no té consumidor abans); s'adapta el test existent de `direct_messages` (ara té dos `CHECK`); el contracte de la cua (`fail` rep la data del proper intent) es defineix aquí i la política de reintents queda per a la 4/8.

## Canvis al vault

- [[model-de-domini]] (secció «Persistència de l'estat i cua de moderació», amb els riscos coneguts) i [[moderation]].

## Pendent / següents passos

- [ ] 3/8: `submit_edit()` al `PostService` i eliminar `Post.edit()`.
- [ ] 4/8: veredicte condicionat a la versió dins del mateix `UPDATE`, worker de la cua, descart d'orfes i política de reintents (nombre i espera).
- [ ] 5/8: filtrar també denúncies, outbox, push i comptadors per estat.
- [ ] Qui fa la cua de revisió humana i amb quina US; sense ella la moderació no s'activa a producció.
- [ ] La cua serveix per a un sol worker (`claim_next` no bloqueja): cal tornar-ho a decidir si hi ha més d'una instància.
- [ ] TG-66 (PR #238) toca `Post`: qui fusioni segon ha de fer que `submit_edit` actualitzi `updated_at`.

## US de Taiga

- TG-81
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0023-convencions-del-model-de-dades]]
