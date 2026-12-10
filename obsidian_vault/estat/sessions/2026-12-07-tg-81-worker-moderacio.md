---
titol: "TG-81: worker de la cua de moderació (4/8)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-81"]
font: "US TG-81, tasca #710; branca feature/TG-81-moderation-worker, apilada sobre feature/TG-81-moderation-enqueue (PR #266)"
etiquetes: [sessio, moderacio]
---

# Sessió 07/12/2026 · TG-81, worker de la cua de moderació (4/8)

## Objectiu

Consumir la cua `moderation_queue`: un sol worker, d'un en un i per ordre d'arribada, que aplica el veredicte del servei `moderation` al contingut encuat, fail-closed, i que recupera la feina després d'un reinici. Criteris 4, 5, 6, 9, 11 i 14 de la US, amb TDD.

## Què s'ha fet

- Quatre cicles TDD (`test:` abans de `feat:`): domini (`retry_delay`, `ModerationTarget`, fora `MessageModerator`), worker d'aplicació (`ModerationWorker`, ports `ModeratedContent` i `StoredImages`, `LocalImageStore.read`), adaptadors de `ModeratedContent` i cablejat (`MODERATION_ENABLED`, `build_moderation_worker`, tasca al `lifespan`, `.env.example`).
- El worker modera també la imatge de les publicacions (TG-96): primer el text i, si és `allow`, la imatge.
- Review (`reviewer-arquitectura`) i correccions amb TDD: errors inesperats amb límit de 10 intents i revisió humana, logs sense contingut ni traça, `hide_parameters=True`, ajustos llegits al principi del `lifespan`, `now` injectat a `apply`, ruta d'imatge acotada a l'arrel de mèdia i mapatge fila ↔ `Post` en un mòdul públic (`posts/mapping.py`, refactor).
- **Excepció de TDD** (review de la PR #268): `5b467267` és un `test:` que ja passava en verd. El comportament (un `ExternalServiceError` de `load`, `apply` o `complete` compta per al límit) ja l'havia introduït `b2466ac9`, i no hi ha cap `fix:` després. El test es manté com a cobertura del cas.
- Verificació local: suite completa (5602 tests i 66 subtests), cobertura global 99 %, `diff-cover` 100 % i mutmut 87,5 % (un supervivent equivalent a `retry_delay`). Cua a 0 a les 13 BD de test.

## Decisions preses

Les ha pres la persona responsable (detall a [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]]):

- `MODERATION_ENABLED` (`false` per defecte): apagat, el worker aprova sense cridar el servei (producció fins que hi hagi la cua de revisió humana); encès, avalua i és fail-closed.
- Servei no disponible: reintents il·limitats, 5 s × 2^intents fins a 5 min. Qualsevol `ValidationError` de l'avaluador o fitxer d'imatge absent: revisió humana.
- El worker fa servir `ContentEvaluator` (TG-101) i s'esborra `MessageModerator`. Ports `ModeratedContent` i `StoredImages` a `domain/moderation`.
- Segona review: els adaptadors de `ModeratedContent` són a cada mòdul (`SqlModeratedPosts`, `SqlModeratedMessages` per al xat i el directe), compostos per tipus a `app.main` (`ModeratedContentByKind`); contracte `import-linter` «la infrastructura de moderació no importa el xat, el directe ni les publicacions».
- `SqlModeratedPosts`: `FOR UPDATE` i `UPDATE … WHERE version` (totes dues a propòsit); missatges amb `WHERE moderation_status = 'pending'`.
- Review: error inesperat → `fail` amb `retry_delay` i, al 10è, revisió humana; logs sense contingut; `hide_parameters`; `now` injectat; ruta acotada; `posts/mapping.py`.
- Risc: l'edició de l'usuari (`SqlPostRepository.update`) pot trepitjar un veredicte (sempre fail-closed). La carrera de dues edicions de la mateixa versió, descoberta a la review, **s'ha corregit** (vegeu sota).

L'agent principal ha decidit, i n'ha informat, que un `ExternalServiceError` de `load`, `apply` o `complete` compta com a error inesperat (errors de BD intermitents durant uns 20 min envien l'element a revisió) i que no cal test de symlink (`resolve()` el cobreix). Nota breu a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

## Canvis al vault

- [[model-de-domini]]: secció «Worker de la cua (TG-81, tasca 4/8)», riscos i pendents actualitzats, fora `MessageModerator`.
- [[moderation]]: imatge de les publicacions, consumidor i fake del client, torn únic, `MODERATION_ENABLED`, secció del worker i estat d'implementació.
- Nota a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].
- Errors: [[2026-12-07-tg-81-feat-abans-del-test-de-les-imatges]], [[2026-12-07-tg-81-isort-amb-un-modul-inexistent]], [[2026-12-07-tg-81-fake-de-cua-sense-tope]], [[2026-12-07-tg-81-crlf-convertits-a-lf]], [[2026-12-07-tg-81-un-error-inesperat-bloquejava-la-cua]], [[2026-12-07-tg-81-el-log-podia-portar-el-text]] i [[2026-12-07-tg-81-asercio-erronia-al-vermell-de-la-review]]. Cap causa nova repetida: les lliçons de CRLF ([[gitflow]]) i del verd simulat (`testing-tdd`, `qa-tester`) ja eren obligatòries i han funcionat.

## Pendent / següents passos

- [ ] 5/8: no difondre el contingut `pending` (també la imatge per `/media/`) i filtrar denúncies, outbox, push i comptadors per estat.
- [ ] 6/8: exposar la revisió pendent al `PATCH` i a l'autora.
- [ ] 7/8: frontend i tests que encara fan servir `CHAT_MESSAGE_REJECTED`.
- [ ] 8/8: esmena formal de les ADR 0030 i 0033 i ADR del worker.
- [ ] Cua de revisió humana abans d'encendre `MODERATION_ENABLED` a producció.
- [x] Rebase sobre `develop` i carrera de dues edicions de la mateixa versió (reviews de la PR #268): `SqlPostRepository.update(post, *, expected_version)` fa un compare-and-swap de la versió llegida dins l'`UPDATE` condicional i la segona edició rep `STALE_WRITE`; `test:` en vermell i `fix:` després. El `FOR UPDATE` i el `WHERE version` de `SqlModeratedContent` es mantenen. Aquest risc ja no impedeix encendre `MODERATION_ENABLED` (queda la cua de revisió humana) ([[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]]).

## US de Taiga

- TG-81
