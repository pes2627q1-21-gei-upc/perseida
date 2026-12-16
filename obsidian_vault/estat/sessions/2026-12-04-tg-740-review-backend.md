---
titol: "Sessió 2026-12-04: review de la PR #234, ocultar el contingut denunciat (TG-740)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-740"]
font: "Review de la PR #234 (03/12/2026); decisions de Manel (04/12/2026); codi a backend/app/{application/chat,infrastructure/chat,infrastructure/direct_chat}"
etiquetes: [sessio, sprint-3, moderacio, denuncies, xat, backend, review]
---

# Sessió 2026-12-04 · Review de la PR #234 (TG-740)

## Objectiu

Atendre la review de la PR #234: tres camins per on el contingut ocultat encara es podia veure, un conflicte amb `develop` i una pregunta sobre la tasca #826.

## Què s'ha fet

- Merge de `develop` (conflicte al frontmatter d'[[api]]: es mantenen TG-740 i TG-101).
- Xat: un reintent amb el mateix `client_message_id` d'un missatge ocultat el retorna sense tornar-lo a difondre (`ChatService.send_message`).
- Xat directe: l'outbox tanca com a lliurat, sense WebSocket ni push, un missatge que s'ha ocultat mentre esperava (`DirectOutboxDispatcher`).
- Xat de sortida: `SqlChatRepository` no troba la sala d'una sortida ocultada (`require_target` i `get_or_create_room` donen 404 `OUTING_NOT_FOUND`) i `list_rooms_of` no la llista.
- Cada canvi amb el seu test en vermell abans (ADR-0028): un unitari i tres d'integració.

## Decisions preses

- La sala d'una sortida ocultada s'oculta amb la sortida, en lloc de deixar el xat viu (Manel, 04/12/2026), d'acord amb el criteri 3 de TG-740.

## Canvis al vault

- [[api]]: reintents, outbox i sala d'una sortida ocultada.
- [[moderation]]: secció de revisió humana (denúncies i contingut ocultat), que demanava la tasca #826.

## Pendent / següents passos

- [ ] Actualitzar la PR apilada #235 amb aquests canvis.

## Review de Simona (tarda)

- Denúncies: `SqlReportableContent` no troba un missatge de la sala d'una sortida ocultada (abans responia 201 amb el text a `content_excerpt`); ara aplica la mateixa regla que el xat. Test d'integració en vermell abans (ADR-0028).
- [[postgres]]: `hidden_at` i la migració `c4d7e2a9f740` a `chat_messages` i `direct_messages`, i files noves per a `outings` i `posts`, que no hi eren.
- Merge de `develop` (TG-78): conflicte al frontmatter d'[[api]] i [[model-de-domini]] (es mantenen TG-740 i TG-78) i dos heads d'Alembic; `c4d7e2a9f740` ara penja de `b7d2e5f8a031` (suspensió), com es va fer a TG-78. Suite: 4268 tests verds.
- Segon merge de `develop` (TG-97, minijoc): tornava a haver-hi dos heads; `c4d7e2a9f740` ara penja de `c4e8b1f6a297`. Suite: 4367 tests verds.

## US de Taiga

- TG-740
