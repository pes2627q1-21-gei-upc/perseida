---
titol: "TG-81: encuament en la mateixa transacció i fora la moderació síncrona (3/8)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-81"]
font: "US TG-81, tasca #709; branca feature/TG-81-moderation-enqueue, apilada sobre feature/TG-81-moderation-persistence (PR #263)"
etiquetes: [sessio, moderacio]
---

# Sessió 07/12/2026 · TG-81, encuament de la moderació (3/8)

## Objectiu

Que el contingut nou (publicacions, missatges del xat d'esdeveniment i de sortida, missatges directes) es desi `pending` i entri a la cua de moderació en la mateixa transacció. També treure la moderació síncrona dels xats. Criteris 1, 2 i 7 de la US, amb TDD.

## Què s'ha fet

- Tres cicles TDD (`test:` abans de `feat:`): publicacions, xat i xat directe.
- `Post.awaiting_verdict`. `PostService.update_post` fa servir `submit_edit()` i, si el text no canvia, no escriu res. S'ha esborrat `Post.edit()`.
- `enqueue_statement` (`infrastructure/moderation/queue_repository.py`; des de la segona review, `infrastructure/persistence/moderation_queue.py`), compartida per `SqlModerationQueue` i pels repositoris de publicacions (`create`/`update`), xat (`add_message`) i directe (`add`, amb l'outbox).
- `ChatService` i `DirectChatService` ja no tenen moderador. S'han esborrat `ApproveAllModerator` i `CHAT_MESSAGE_REJECTED` (backend, README i catàleg de `gestio-errors`).
- Tests d'integració amb neteja comuna de la cua (`tests/integration/moderation_queue_cleanup.py`, fixtures autouse) i `moderation_queue` a `isolation.py`.
- Després de la review: tests de rollback (si falla l'encuament no queda ni contingut ni outbox). També s'han tret els tests que només comprovaven absències i el fake mort del moderador.
- Verificació local: suite completa amb cobertura (99 % global), `diff-cover` al 100 % i mutmut al 100 % (73 mutants).

## Decisions preses

Les ha pres la persona responsable (vegeu [[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]):

- Encuar en la mateixa transacció que el contingut, dins dels repositoris, com l'outbox ([[0034-outbox-xat-directe]]). Per això ja no cal la reconciliació de la 4/8.
- Treure ja la moderació síncrona. `MessageModerator` i `Verdict` es queden per al worker.
- Estat intermedi acceptat: el contingut `pending` es difon fins a la 5/8, i el `PATCH` d'una publicació aprovada respon amb el text aprovat fins a la 6/8. Els missatges entren a la cua amb la versió 1.
- Els 4 tests del frontend que fan servir `CHAT_MESSAGE_REJECTED` com a exemple de 422 no es toquen (7/8).
- Review: la concurrència de `SqlPostRepository.update` (l'última escriptura guanya) es resol a la 4/8 amb el worker. S'afegeixen els tests de rollback, es treuen els tests d'absència i es documenta el cas límit del helper de neteja.
- La lliçó repetida (un error del constructor o d'import amaga un error del test en vermell) passa a la skill `testing-tdd` i al subagent `qa-tester`.

L'agent principal ha decidit i n'ha informat que el límit de freqüència compta també quan es reenvia el mateix text, que ja era així abans.

## Canvis al vault

- [[model-de-domini]]: nova secció d'encuament, riscos actualitzats (fora el de l'`enqueue` en sessió pròpia; s'hi afegeixen la concurrència d'`update` i les files òrfenes).
- [[moderation]], [[chat]] i [[api]]: sense moderació síncrona ni `CHAT_MESSAGE_REJECTED`, i amb l'estat intermedi.
- Notes d'esmena a [[0030-protocol-websocket-i-revocacio-per-pub-sub]] i [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]; frase actualitzada a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].
- Errors: [[2026-12-07-tg-81-typeerror-amagava-un-tall-del-test]], [[2026-12-07-tg-81-git-add-amb-ruta-esborrada]], [[2026-12-07-tg-81-base-de-l-stack-a-main]] i [[2026-12-07-tg-81-dos-heads-en-rebasar-la-pila]].
- [[pr-apilades-amb-gh-stack]]: sempre `--base develop`, i com canviar la base d'una PR que és dins d'un stack.
- Pila rebasada sobre `develop` després de TG-96: la migració de moderació penja ara de `f1a96c3d2b40`; [[pr-apilades-amb-gh-stack]] demana verificar cada capa després de `gh stack rebase`, i la skill `testing-integracio` comprovar `alembic heads`.

## Pendent / següents passos

- [ ] 4/8: worker de la cua, veredicte condicionat a la versió dins del mateix `UPDATE` (amb la publicació tornada a llegir dins de la transacció), descart d'orfes i política de reintents.
- [ ] 5/8: no difondre el contingut `pending` i filtrar denúncies, outbox, push i comptadors per estat.
- [ ] 6/8: exposar la revisió pendent al `PATCH` i a l'autora.
- [ ] 7/8: tests del frontend que encara fan servir `CHAT_MESSAGE_REJECTED`.
- [ ] 8/8: esmena formal de les ADR 0030 i 0033.
- [ ] Cap PR de la pila no s'ha de fusionar ni desplegar sense el worker.

## US de Taiga

- TG-81
