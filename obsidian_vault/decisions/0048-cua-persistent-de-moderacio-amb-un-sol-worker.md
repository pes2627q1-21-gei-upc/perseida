---
titol: "Cua persistent de moderació amb un sol worker"
tipus: adr
estat: acceptada
data: "2026-12-11"
us: ["TG-81", "TG-96", "TG-101", "TG-68"]
font: "TG-81, tasques #708 (2/8, persistència i cua), #709 (3/8, encuament), #710 (4/8, worker), #711 (5/8, difusió i lectures) i #712 (6/8, estat a l'API i avís a l'autora): decisions de la persona responsable recollides a model-de-domini, components/moderation, components/api i les sessions del 06/12, 07/12 i 08/12/2026; backend/app/domain/moderation, backend/app/application/moderation/worker.py i backend/app/infrastructure/moderation; recollida a la tasca #714 (8/8, 08/12/2026); reviews de la 4/8, 6/8 i 8/8 i rebase sobre develop (09/12/2026), que la renumera de 0046 a 0047; rebase sobre develop amb TG-62 (10/12/2026), que la renumera de 0047 a 0048; review de la 2/8 (#708, 10/12/2026): risc del downgrade; TG-68, tasca TG-839 (11/12/2026): tipus `story`"
etiquetes: [adr, moderacio, cua, worker, postgres, backend]
---

# ADR-0048 · Cua persistent de moderació amb un sol worker

Complementa [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. Aquesta ADR recull decisions ja preses a les tasques 2/8 a 6/8 de TG-81; el detall és a les seccions enllaçades.

## Context

[[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] decideix una moderació local i asíncrona: el contingut espera en una cua persistent, un sol worker l'avalua d'un en un i res es difon sense avaluar. Deixava obert com es desa la cua, com s'hi entra, què fa el worker quan el servei no respon i com es difon el contingut aprovat. El servei `moderation` processa les peticions d'una en una ([[moderation#Configuració]]) i l'API és un sol procés ([[0003-un-sol-proces-fastapi]]).

## Decisió

- **Cua persistent a PostgreSQL** (2/8): taula `moderation_queue`, una fila per `(content_type, content_id, version)`. És genèrica: sense FK i sense text; el text es llegeix de la taula del contingut quan es processa. Avui admet `chat_message`, `direct_message`, `post` i `story` (les publicacions de 24 h de TG-68, afegides a la tasca TG-839 seguint aquests passos, sense difusió en directe). Per a un tipus nou cal una migració que ampliï el `CHECK` de `content_type` (`ModerationQueueRow`, `backend/app/infrastructure/persistence/moderation_queue.py`), afegir-lo a `ContentKind` (`backend/app/domain/moderation/models.py`), implementar el port `ModeratedContent` (`load`, `apply`, `outcome`) al mòdul del contingut, registrar-lo a `build_moderated_content` (`backend/app/main.py`; si falta, l'aplicació no arrenca) i, si es difon en directe, ampliar l'escoltador d'aprovació (port `ApprovedContentListener`, adaptador `ChatApprovalListener`); l'estructura de la taula no canvia. `id` `bigint` d'identitat dona l'ordre d'arribada: és una excepció a la clau primària UUIDv7 de [[0023-convencions-del-model-de-dades]], declarada al callout «Esmena: clau primària de les taules de cua» de l'ADR-0023 i limitada a les taules de cua internes. Detall a [[model-de-domini#Persistència de l'estat i cua de moderació (TG-81, tasca 2/8)]].
- **Encuament en la mateixa transacció** (3/8): el repositori desa el contingut `pending` i l'encua en la mateixa transacció, com l'outbox del directe ([[0034-outbox-xat-directe]]). Si falla una cosa, no es desa cap de les dues. Un reintent idempotent no torna a encuar. No hi ha moderació síncrona. Detall a [[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]].
- **Un sol worker** (4/8): `ModerationWorker` és una tasca del `lifespan` dins el procés de l'API. Pren un element cada vegada, per ordre d'arribada, i espera 1 s si no hi ha res per fer. `claim_next` no bloqueja res: està pensat per a un sol worker. Detall a [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]].
- **Un adaptador per mòdul** (4/8 i 6/8, [[0016-ports-i-entitats-riques-al-domini]]): la infraestructura de moderació no importa el xat, el directe ni les publicacions (contracte d'`import-linter`). Cada mòdul implementa `ModeratedContent` per al seu contingut, `ModeratedContentByKind` tria per tipus i tot es compon a `backend/app/main.py`. L'avís a l'autora demana l'autora i l'estat al mateix port (`outcome`). La taula de la cua i la sentència d'encuament són a `infrastructure/persistence`, perquè les comparteixen els repositoris de contingut.
- **Què s'avalua** (4/8): primer el text; si és `allow` i és una publicació (no una revisió) amb imatge, també la imatge (TG-96). Un contingut sense text (una publicació de 24 h, TG-839) només s'avalua per la imatge; `ModerationTarget` exigeix text o imatge i, si mai n'arribés un de buit, el worker el porta a revisió humana.
- **Fail-closed** (4/8): amb la moderació encesa, el worker no aprova res sense veredicte. Perquè també valgui amb dues edicions concurrents d'una publicació, l'edició desa amb *compare-and-swap* sobre la versió llegida: la segona edició d'una mateixa versió rep `409 STALE_WRITE` (review de la 4/8).
  - Si el servei no respon, l'element es reintenta sense límit, amb una espera de 5 s × 2^intents fins a 5 min.
  - Una entrada que el servei rebutja o una imatge sense fitxer van a revisió humana (`in_review`).
  - Un error inesperat també es reintenta. Quan un error inesperat fa el 10è intent fallit de l'element (de qualsevol mena, també els del servei sense resposta), l'element va a revisió humana i surt de la cua.
- **`MODERATION_ENABLED`** (4/8): `false` per defecte. Apagat, el worker aprova el que hi ha a la cua sense cridar el servei. És l'estat de producció fins que hi hagi la cua de revisió humana: la moderació no s'activa sense aquesta cua ([[0041-moderacio-local-asincrona-amb-singguard-i-falconsai#Pendent de decidir]]).
- **Difusió i lectures** (5/8): els altres només veuen el contingut aprovat; l'autora veu el seu en qualsevol estat. El worker difon el missatge del xat d'esdeveniment o de sortida quan l'aprova, *best effort*. L'outbox del directe espera el veredicte. Detall a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]].
- **Avís a l'autora** (6/8): després de cada veredicte, el worker envia la trama `moderation.status` al canal privat de l'autora, *best effort* i sense desar-la. Detall a [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]] i [[api#Estat de moderació a l'API (TG-81, tasca 6/8)]].
- **Logs sense contingut** (4/8): tipus de contingut, id, intents i tipus d'error; mai el text ni la traça.

## Conseqüències

### Positives

- No hi pot haver contingut `pending` sense fila a la cua i no cal cap reconciliació (3/8).
- La cua sobreviu a un reinici de l'API: un element que no s'ha completat torna a sortir, i el veredicte es desa abans de completar-lo (4/8).
- Un element fallit s'ajorna i deixa passar els següents; un element trencat no bloqueja la cua (2/8 i 4/8).
- Amb la moderació encesa, el worker no aprova res sense veredicte (4/8).

### Negatives (assumides)

- Els riscos acceptats són a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]] (callout «Riscos coneguts») i a [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]]. En resum:
  - Un sol worker i un element cada vegada: en una ràfaga, la latència creix amb la cua. Amb la moderació apagada, el xat i els directes triguen fins a ~1 s més (sondeig).
  - La difusió i l'avís a l'autora són *best effort*: si Redis falla o el procés cau entre el veredicte i el final de l'element, no arriben en directe (el contingut és a l'historial i al REST).
  - Errors de BD intermitents durant uns 20 min envien l'element a revisió humana (mai s'aprova).
  - Una edició de l'usuari llegida abans d'un veredicte el pot trepitjar: el text nou queda `pending` i s'encua, o, si l'autora tornava al text aprovat, es mostra aquest sense revisió. En cap cas es mostra un text no avaluat: és fail-closed.
  - Entre dues edicions concurrents de la mateixa versió d'una publicació guanya la primera que arriba, no la més nova (excepció al *last-write-wins* de TG-66, [[0011-client-offline-sqlite-last-write-wins]]): l'altra rep `409 STALE_WRITE`.
  - Un missatge directe `in_review` es tanca a l'outbox: si després s'aprova, no es lliura en directe.
  - Si Redis cau, cada element s'endarrereix uns 2 s per l'avís a l'autora (uns 4 s per a un missatge del xat aprovat, que també es difon).
- **Un downgrade seguit d'un upgrade reaprova el contingut.** Desfer la migració de moderació (`a3f1c9d2b845`) esborra l'estat; en tornar-la a aplicar, tot queda `approved` i sense revisions pendents, també el que era `pending` o `in_review`. Risc acceptat per la persona responsable arran de la review de la 2/8 (10/12/2026): fer fallar el downgrade trencaria el rollback automàtic ([[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions]]), i abans de qualsevol downgrade es fa una còpia de la base de dades ([[0035-copies-de-seguretat-de-postgresql-al-cd]]).
- `in_review` no té cap sortida: la revisió humana encara no existeix.
- Amb `MODERATION_ENABLED=false` (producció) tot s'aprova sense avaluar.

## Alternatives descartades

- Reconciliar el contingut `pending` sense fila a la cua (previst a la 2/8 per a la 4/8): no cal, perquè s'encua en la mateixa transacció (3/8).
- Moderació síncrona en enviar (`MessageModerator`, `ApproveAllModerator`): s'esborra a la 3/8 i la 4/8; la moderació és asíncrona segons [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].
- Un índex de la cua que comenci per `next_attempt_at`: no tornaria les files per ordre d'arribada; la clau primària ja serveix `ORDER BY id` (2/8).
- La difusió del worker com a mètode de `ChatService`: va en una classe petita, `ApprovedMessagePublisher`, perquè el worker no hagi de construir el servei sencer (5/8).

## US de Taiga relacionades

- TG-81 (moderació i revisió humana)
- TG-96 (imatges de les publicacions)
- TG-101 (servei de moderació)

## Enllaços

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] (complementa)
- [[0030-protocol-websocket-i-revocacio-per-pub-sub#Actualització (TG-81)]], [[0033-xat-per-esdeveniment-sala-missatge-i-flux#Actualització (TG-81)]] i [[0034-outbox-xat-directe#Actualització (TG-81)]]
- [[model-de-domini#Estats de moderació del contingut (TG-81)]], [[moderation]], [[api]], [[chat]], [[frontend#Estat de moderació al client (TG-81, tasca 7/8)]]
- Sessions: [[2026-12-06-tg-81-persistencia-moderacio]], [[2026-12-07-tg-81-encuament-moderacio]], [[2026-12-07-tg-81-worker-moderacio]], [[2026-12-07-tg-81-difusio-i-lectures]], [[2026-12-08-tg-81-estat-a-l-api]]
