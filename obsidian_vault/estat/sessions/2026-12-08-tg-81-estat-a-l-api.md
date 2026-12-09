---
titol: "TG-81: estat de moderació a l'API i trama moderation.status (6/8)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-81"]
font: "US TG-81, tasca #712; branca feature/TG-81-moderation-api, apilada sobre feature/TG-81-moderation-broadcast (PR #269)"
etiquetes: [sessio, moderacio]
---

# Sessió 08/12/2026 · TG-81, estat de moderació a l'API (6/8)

## Objectiu

Que l'autora pugui saber si el seu contingut s'està avaluant o està en revisió: estat de moderació als DTO REST, als acks i a les trames WebSocket, trama nova de veredicte i OpenAPI regenerada. Criteris 1, 10 i 12 de la US (la part del backend del 10), amb TDD.

## Què s'ha fet

Quatre cicles TDD, cada `test:` abans del seu `feat:` o `fix:`:

- **A. DTO REST** (`c3e22ace`, `6bfd82f3`, `78ec0623`):
  - `moderation_status` obligatori als missatges del xat i del directe i a les publicacions;
  - `last_message_moderation_status` (nul·lable) a la llista de converses;
  - `pending_revision` de la publicació, només per a l'autora;
  - `openapi.json` i `schema.d.ts` regenerats;
  - tres línies del frontend perquè compili amb el camp obligatori.
- **B. Acks i trames WebSocket** (`6578af7d`, `507e660f`): els acks de `message` i `dm.send` porten l'estat (`pending` si és nou, el real en un reintent) i les trames `message` i `dm.message`, l'aprovat.
- **C. Trama `moderation.status`** (`e374c6cb`, `086e45c2`): port `ModerationStatusNotifier`, adaptador `PubSubModerationStatusNotifier` i avís del worker després de cada `apply`, *best effort*.
- **D. Versió vella d'una publicació** (`2e281b80`, `555ba69b`): troballa de la review; l'avís no s'envia si el veredicte és d'una versió anterior.

## Decisions preses

Les ha preses la persona responsable (detall a [[api#Estat de moderació a l'API (TG-81, tasca 6/8)]]):

- `moderation_status` obligatori per a tothom; els altres sempre veuen `approved`.
- Publicació aprovada amb edició: `text` aprovat i `pending_revision` només per a l'autora.
- Trama `moderation.status` a l'autora en cada veredicte dels tres tipus, des del worker, *best effort*.
- Obligatorietat a l'OpenAPI segons la convenció de cada model: `pending_revision` obligatori i nul·lable; `last_message_moderation_status` amb valor per defecte `None`.
- **Desviació del pla:** el frontend mínim (missatge optimista `pending`, directe en viu `approved`, el nucli del xat conserva l'estat) va en aquesta PR, amb TDD. Les etiquetes visuals continuen a la 7/8.
- `content_type` són els valors de `ContentKind`; nom `PubSubModerationStatusNotifier`.
- Filtre únic `_hide_verdicts` a `Harness.connect` per als tests WebSocket antics.
- **Risc documentat:** l'avís s'espera abans de `complete` i, si Redis cau, cada element s'endarrereix uns 2 s (el `socket_timeout`); la cua és per a un sol worker.

Decisions de l'agent principal, de les quals se n'ha informat: `useChatSocket` no es toca; els tipus d'ack del frontend no es toquen; les trames porten `message.moderation_status.value` en lloc del literal `"approved"`, amb el mateix criteri que els DTO.

## Verificació

- **Backend:**
  - suite completa en verd (5782 tests i 66 subtests), cobertura global del 99,54 %;
  - `diff-cover` del 100 % (76 línies);
  - mutmut: 5/5 mutants morts;
  - ruff, `mypy app tests`, 17 contractes i `test_openapi_copy` en verd.
- **Frontend (cicle A):** `tsc`, `eslint`, `prettier` i 893 tests en verd. Stryker instrumenta 2 mutants.

## Review

`reviewer-arquitectura`: cap troballa crítica ni alta.

- **Mitjana:** al frontend, el missatge optimista queda `pending` en memòria. `addLive` es queda la primera còpia, el `socketClient` descarta `moderation.status` i no es fa servir `ack.moderation_status`. Avui no es veu, perquè les etiquetes són de la 7/8. Decisió de la persona: a l'abast de la 7/8 ([[api#Estat de moderació a l'API (TG-81, tasca 6/8)]]).
- **Baixa:** l'adaptador no comparava la versió de la publicació. Corregit al cicle D ([[2026-12-08-tg-81-veredicte-de-versio-vella]]).
- **Baixa:** l'avís s'espera abans de `complete` sense timeout propi. Risc documentat per decisió de la persona: el client Redis del worker ja té un `socket_timeout` de 2 s ([[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]]).
- **Baixa:** l'adaptador llegeix les taules del xat, del directe i de les publicacions. Acceptat llavors amb el precedent de `SqlModeratedContent`; la segona review (`oorbea`, 09/12, límit de capa d'ADR-0016) ho va revertir: ara el notifier demana l'autora i l'estat al port `ModeratedContent.outcome` i cada mòdul el resol al seu adaptador (vegeu «Segona review» a sota).
- **Baixa:** un client que envia `moderation.status` rep `VALIDATION_ERROR` en lloc d'`UNKNOWN_FRAME_TYPE`. És el mateix tractament que `dm.message`, documentat a [[0030-protocol-websocket-i-revocacio-per-pub-sub]] i [[api]].
- **Baixa:** la prova d'extrem a extrem per WebSocket només cobreix `chat_message`; el directe i les publicacions es proven a l'adaptador amb `FakePubSub`. Acceptat: el canal i el camí són els mateixos per als tres.

### Segona review (09/12/2026)

- **Mitjana, límit de capa (`oorbea`):** `status_notifier.py` importava les taules i el mapatge del xat, del directe i de les publicacions. Decisió: ampliar el port `ModeratedContent` amb `outcome(item) -> ContentOutcome | None` (autora i estat efectiu) en lloc d'un port nou, perquè els mateixos adaptadors per mòdul que ja carreguen i apliquen el veredicte (capa 4/8) també el resolen, i es compon tot a `main.py`. Cicle TDD: `test:` en vermell (el notifier no té cap altra via que el port) i `refactor:`. El criteri de versió de la publicació (cicle D) es manté a `SqlModeratedPosts.outcome`.
- Al rebasar sobre la 5/8: el notifier es passa al worker per paràmetre (`notifier=`), com el `listener=` de la 5/8, perquè `build_moderation_worker` ja no coneix Redis.

## Errors

- [[2026-12-08-tg-81-trama-nova-trencava-tests-ws]]
- [[2026-12-08-tg-81-veredicte-de-versio-vella]]

Incidències d'entorn, sense nota:

- `backend/mutants/` (ignorat per git) trenca `mypy .`; cal fer servir `mypy app tests`.
- Un worktree sense `.env` necessita les variables de PostgreSQL exportades.

## Canvis al vault

- [[api]]: secció «Estat de moderació a l'API (TG-81, tasca 6/8)», `PATCH` de publicacions, ack de `dm.send` i pendents de la 7/8.
- [[chat]]: ack i camps del missatge; `direct-user` és el canal privat de la persona.
- [[moderation]]: secció «Avís del veredicte a l'autora (TG-81, tasca 6/8)» amb riscos, i estat; l'adaptador demana l'autora al port `ModeratedContent.outcome` (segona review).
- [[model-de-domini]]: fora l'avís «fins a la 6/8» del `PATCH`, amb el comportament actual.
- [[0030-protocol-websocket-i-revocacio-per-pub-sub]]: nota del tipus de trama nou.

## Pendent / següents passos

- [ ] Obrir la PR (draft, apilada sobre #269) i review d'una altra persona.
- [ ] 7/8: etiquetes al frontend, fusionar l'estat quan arriba la difusió aprovada amb el mateix `id`, consumir `moderation.status` al client WebSocket i fer servir `moderation_status` de l'ack.
- [ ] 8/8: esmena formal de les ADR 0030, 0033 i 0034 i ADR del worker.
- [ ] La imatge `/media/` d'una publicació pendent continua accessible per URL.
- [ ] Comptadors de supervisió i transicions de la revisió humana.
- [ ] Cua de revisió humana abans d'encendre `MODERATION_ENABLED` a producció.

## US de Taiga

- TG-81
