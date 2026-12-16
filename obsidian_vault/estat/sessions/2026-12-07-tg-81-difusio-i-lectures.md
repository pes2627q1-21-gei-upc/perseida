---
titol: "TG-81: difusió i lectures només del contingut aprovat (5/8)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-81"]
font: "US TG-81, tasca #711; branca feature/TG-81-moderation-broadcast, apilada sobre feature/TG-81-moderation-worker (PR #268)"
etiquetes: [sessio, moderacio]
---

# Sessió 07/12/2026 · TG-81, difusió i lectures (5/8)

## Objectiu

Que només es difongui i es mostri als altres el contingut aprovat: l'outbox del directe espera el veredicte, el xat d'esdeveniment es difon des del worker i es filtren historials, previsualitzacions, no llegits, llistats de publicacions i denúncies. Criteris 3, 4 i 5 de la US, amb TDD.

## Què s'ha fet

- Quatre cicles TDD, cada `test:` abans del seu `feat:`:
  - **Outbox del directe.** Les pendents queden fora del lot. Només es lliura l'aprovat, i l'`in_review` es tanca sense lliurar.
  - **Xat d'esdeveniment i de sortida.** L'enviament ja no publica. La difusió es fa amb el port `ApprovedContentListener`, l'adaptador `ChatApprovalListener` i `ApprovedMessagePublisher`. Els tests WebSocket fan servir un worker pas a pas.
  - **Lectures i denúncies.** S'aplica el filtre `approved OR autor = lector`. Els no llegits compten només l'aprovat, i les denúncies exigeixen contingut aprovat.
  - **Correccions de la review.** Els logs de l'outbox ja no porten contingut, i `count_unread` compta només l'aprovat.
- **Review** (`reviewer-arquitectura`): cap troballa crítica ni alta.
- **Verificació local:**
  - suite completa en verd (5705 tests i 66 subtests), cobertura global del 99 %;
  - `diff-cover` del 100 % (81 línies);
  - mutmut no s'ha executat: al domini només han canviat ports.

## Decisions preses

Les ha pres la persona responsable (detall a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]]):

- **Visibilitat:** l'autora veu el seu contingut en qualsevol estat; els altres només veuen l'aprovat. El filtre és en SQL.
- **Difusió del xat d'esdeveniment:**
  - la fa el worker en aprovar el missatge, *best effort* i sense outbox nou;
  - la trama porta `from: null`, de manera que l'autora rep el seu propi missatge (el client el deduplica per `id`);
  - no es marca la guarda de republicació;
  - l'error del publisher arriba al worker, que el registra.
- **Denúncies:** només es pot denunciar contingut aprovat.
- **Acceptat com a risc:** un missatge aprovat tard conserva el seu `sent_at` (ordre i no llegits).
- **Review:** els logs de l'outbox es corregeixen en aquesta tasca, i s'afegeix el filtre a `count_unread`.

L'agent principal ha decidit, i n'ha informat, que la difusió va en una classe petita (`ApprovedMessagePublisher`) en lloc d'un mètode de `ChatService`. Així el worker no ha de construir el servei sencer.

## Canvis al vault

- [[chat]]:
  - responsabilitat;
  - diagrama del flux, amb la difusió des del worker;
  - errors de publicació;
  - outbox del directe i estat.
- [[moderation]]: estat de la 5/8 i denúncies d'aprovats.
- [[model-de-domini]]: secció «Difusió i lectures (TG-81, tasca 5/8)», riscos i pendents.
- [[api]]: historials, llistat de publicacions, converses, `PUBSUB_UNAVAILABLE` i 404 de denúncies.
- Notes a les ADR:
  - [[0033-xat-per-esdeveniment-sala-missatge-i-flux]];
  - [[0034-outbox-xat-directe]];
  - [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].
- Errors registrats:
  - [[2026-12-07-tg-81-mutant-del-worker-deixa-un-pytest-orfe]]: és el segon cas de la mateixa causa, i la lliçó passa a ser obligatòria a la skill `testing-tdd`;
  - [[2026-12-07-tg-81-fixture-stepped-no-trobada-als-directes]];
  - [[2026-12-07-tg-81-ultim-missatge-sense-estat-de-moderacio]];
  - [[2026-12-07-tg-81-expectativa-erronia-de-l-historial-directe]], [[2026-12-07-tg-81-test-amb-nom-repetit-no-s-executava]] i [[2026-12-07-tg-81-validacio-de-mutacions-contaminada]].

## Pendent / següents passos

- [ ] 6/8: exposar l'estat a la vista de l'autora i la revisió pendent al `PATCH`.
- [ ] 7/8: etiqueta «s'està avaluant» o «en revisió» al frontend.
- [ ] 8/8: esmena formal de les ADR 0030, 0033 i 0034 i ADR del worker.
- [ ] La imatge `/media/` d'una publicació pendent continua accessible per URL.
- [ ] Comptadors de supervisió.
- [ ] Cua de revisió humana abans d'encendre `MODERATION_ENABLED` a producció.

## US de Taiga

- TG-81
