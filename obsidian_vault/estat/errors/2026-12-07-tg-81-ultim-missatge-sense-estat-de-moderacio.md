---
titol: "L'últim missatge de les sales i de les converses sortia sense estat de moderació"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, vermell del cicle C"
fase: review
capa: backend
regressio: "backend/tests/integration/chat/test_chat_repository.py i backend/tests/integration/direct_chat/test_direct_chat_repository.py (test_tg81_t5_*)"
commit: "87990aab"
llico: cap
etiquetes: [error-testing, moderacio]
---

# L'últim missatge de les sales i de les converses sortia sense estat de moderació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el filtre per lector, el darrer missatge aprovat d'una sala (`list_rooms_of`) i d'una conversa (`summaries_of`) sortia amb `moderation_status = pending`.

## Causa

Les dues consultes construeixen el missatge a mà a partir de columnes soltes, i no llegien `moderation_status`, així que quedava el valor per defecte del domini.

## Correcció

Les dues consultes seleccionen i mapegen `moderation_status`.

## Test de regressió

`test_tg81_t5_the_last_message_of_a_room_is_the_last_one_the_user_sees`, `test_tg81_t5_the_summary_shows_the_recipient_the_last_approved_message` i `test_tg65_c7_summaries_are_by_last_message_with_preview_and_unread`.

## Lliçó

Cap canvi de skill: és la lliçó de [[2026-12-05-tg-81-estat-de-moderacio-a-la-trama-del-xat]] (en afegir un camp al domini, cal revisar on es construeix o es bolca el model), aplicada als mapatges fets a mà.
