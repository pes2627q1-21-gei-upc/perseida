---
titol: "Sessió 2026-12-02: una connexió de pub/sub per procés (issue #663)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-663"]
font: "Taiga: issue #663 (27/11/2026); decisions de Manel (02/12/2026); codi a backend/app/infrastructure/cache/"
etiquetes: [sessio, sprint-3, redis, pubsub, xat, backend]
---

# Sessió 2026-12-02 · Una connexió de pub/sub per procés (issue #663)

## Objectiu

Resoldre la issue #663 de Taiga: cada subscripció del xat prenia una connexió del pool de Redis que comparteixen la cache i les sessions, i amb unes 25 usuàries el pool s'esgotava i l'API REST responia 503.

## Què s'ha fet

- `RedisSubscriptions` (`app/infrastructure/cache/redis_subscriptions.py`): una sola connexió de pub/sub per procés, una subscripció a Redis per canal, una tasca lectora i una cua per subscriptor. El bloc de `subscribe` s'obre quan Redis confirma la subscripció. La connexió es tanca quan ningú escolta i es torna a obrir amb la subscripció següent.
- `RedisPubSub` delega les subscripcions a `RedisSubscriptions`; `get_pubsub` passa la de `app.state.redis_subscriptions`, que crea i tanca el `lifespan`.
- Configuració: `REDIS_MAX_CONNECTIONS` (100) i `REDIS_PUBSUB_QUEUE_SIZE` (1.000), a `RedisSettings` i a `backend/.env.example`.
- Tests: d'integració contra Redis real (una sola connexió, repartiment per canal, subscripció activa en entrar, sortida, tancament quan ningú escolta, subscriptor lent, connexió perduda i 40 subscripcions amb un pool de 5) i unitaris (fallada en subscriure's, confirmació que no arriba, cancel·lació mentre se subscriu, `UNSUBSCRIBE` fallit, connexió perduda abans de confirmar, configuració i `get_pubsub`).
- Els arnesos d'integració que munten `app.state.redis` també munten `app.state.redis_subscriptions`.
- Tests adaptats al comportament nou: el recompte de `PUBLISH`/`PUBSUB NUMSUB` és per procés (presència i dues instàncies del xat directe) i, amb Redis refusant connexions noves, subscriure's a una sala fa servir la connexió compartida (criteri 11 de TG-63).
- Suite completa del backend dues vegades seguides: 3.613 tests en verd i 99,35 % de cobertura.
- 03/12: test d'integració que demana la issue (`test_websocket_redis.py`): 8 WebSockets (32 subscripcions) amb un pool de 5 connexions; un endpoint REST que fa servir el pool continua responent, es pot iniciar una sessió i els missatges arriben. Amb el `RedisPubSub` anterior falla amb `MaxConnectionsError: Too many connections`. Els tests es reanomenen `test_tg663_*` (convenció del backend). Suite completa: 3.617 tests en verd i 99 % de cobertura.

## Problemes trobats

- Sortir d'una subscripció esperava Redis dins del `finally`; quan el WebSocket es tancava, la tasca es cancel·lava allà i el `TestClient` fallava amb `CancelledError`. Ara sortir només actualitza el registre i l'`UNSUBSCRIBE` i el tancament van en tasques a part.
- Amb més de 15 workers de pytest no hi ha prou bases de dades de Redis: en local cal `-n 15` o menys.

## Decisions preses

- [[0042-una-connexio-de-pub-sub-per-proces]]: Manel tria el pub/sub compartit (no només pujar `max_connections`) i que un subscriptor lent falli sol, sense descartar missatges.
- Valors per defecte proposats: pool de 100 (el de redis-py) i cua de 1.000 missatges per subscriptor; configurables per variable d'entorn.
- Els tests d'integració donen un nom propi al client de Redis i només miren (i maten) les seves connexions, per no tocar les d'altres workers de pytest ni les de l'API que corre en local.

## Canvis al vault

- ADR nova [[0042-una-connexio-de-pub-sub-per-proces]] i enllaç a l'índex.
- [[redis]]: variables i subscripcions compartides.
- [[0030-protocol-websocket-i-revocacio-per-pub-sub]]: la feina futura de les connexions de pub/sub queda resolta per l'ADR-0042.

## Pendent / següents passos

- [x] Obrir la PR de `feature/TG-663-pool-redis-xat` cap a `develop` (#233).
- [x] Review de la #233: l'ADR passa a la 0042 i es tanca la carrera de la reconnexió ([[2026-12-04-tg-663-review-pub-sub]]).
- [ ] Repetir la prova de càrrega de l'Sprint 2 (26/11) amb el canvi desplegat.

## US de Taiga

- TG-663 (issue)
