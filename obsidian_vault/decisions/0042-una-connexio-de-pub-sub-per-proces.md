---
titol: "Una connexió de pub/sub de Redis per procés per a totes les subscripcions"
tipus: adr
estat: acceptada
data: "2026-12-02"
us: ["TG-663"]
font: "Taiga: issue #663 (prova de càrrega del 26/11/2026, sprint report de l'Sprint 2); decisions de Manel (02/12/2026); codi de redis-py 8.1 (PubSub.listen)"
etiquetes: [adr, backend, redis, pubsub, websocket, rendiment]
---

# ADR-0042 · Una connexió de pub/sub de Redis per procés per a totes les subscripcions

## Context

Cada `subscribe` de `RedisPubSub` obria una connexió de pub/sub pròpia, presa del mateix pool que fan servir la cache, les sessions i les publicacions. Cada connexió WebSocket en manté unes quatre (revocació de sessió, sala perduda, xat directe i una per sala), i el pool de redis-py té 100 connexions per defecte. La prova de càrrega del 26/11/2026 ho va esgotar amb unes 25 usuàries de xat: les connexions noves es tancaven amb 1013, gairebé no es lliuraven missatges i l'API REST responia 503 (`SESSION_UNAVAILABLE`) en endpoints que no tenen res a veure amb el xat (issue #663). [[0030-protocol-websocket-i-revocacio-per-pub-sub|ADR-0030]] ja ho preveia com a feina futura.

## Decisió

Totes les subscripcions del procés comparteixen **una sola connexió de pub/sub** (`RedisSubscriptions`, `app/infrastructure/cache/redis_subscriptions.py`), creada al `lifespan` i desada a `app.state.redis_subscriptions`. Només canvia l'adaptador: el port `PubSub` i el xat no es toquen.

- **Una subscripció a Redis per canal**, per molts subscriptors que tingui. Una tasca lectora reparteix cada missatge a la cua de cada subscriptor del canal. El bloc `async with subscribe(...)` no s'obre fins que Redis confirma la subscripció, de manera que un missatge publicat just després arriba (contracte del port).
- **La connexió només hi és mentre algú escolta:** en sortir l'últim subscriptor es tanca, i la subscripció següent n'obre una de nova.
- **Sortir no espera Redis:** qui surt pot ser una tasca que s'està cancel·lant (un WebSocket que es tanca), així que només actualitza el registre de subscriptors; l'`UNSUBSCRIBE` i el tancament de la connexió es fan en tasques a part, que `aclose()` espera en aturar l'app.
- **Subscriptor lent:** si es queda `REDIS_PUBSUB_QUEUE_SIZE` missatges enrere (1.000 per defecte), falla ell sol amb `PUBSUB_UNAVAILABLE` després dels missatges que ja tenia. La seva connexió WebSocket es tanca amb 1013 i l'app es torna a connectar. Els altres no ho noten (decisió de Manel, 02/12/2026). És el que fa Redis amb un subscriptor lent (límit del buffer de sortida).
- **Connexió perduda:** tots els subscriptors fallen amb `PUBSUB_UNAVAILABLE` (com abans, quan queia la connexió pròpia) i la subscripció següent es torna a connectar. També si es perd mentre una altra subscripció espera Redis: aquesta falla, no deixa cap lector sobre la connexió vella i la torna a tancar, perquè el `subscribe` pot haver agafat una connexió del pool. Qualsevol error, encara que redis-py no el documenti, es tradueix a `PUBSUB_UNAVAILABLE` i acaba tancant la connexió (review de la PR #233, 04/12/2026).
- **Pool configurable:** `REDIS_MAX_CONNECTIONS` (100 per defecte, el de redis-py) per a la cache, les sessions i les publicacions. Ja no depèn del nombre d'usuàries de xat.

`RedisPubSub` sense `RedisSubscriptions` (scripts i tests que només construeixen l'adaptador) en crea una de pròpia.

## Conseqüències

### Positives

- El xat ocupa una connexió de Redis per procés, no unes quatre per WebSocket: el pool queda per a l'API REST.
- Un test d'integració obre 40 subscripcions amb un pool de 5 connexions i comprova que la cache continua responent.
- Els límits de `WS_MAX_CONNECTIONS_PER_USER` i `WS_MAX_ROOMS` ja no són els que protegeixen Redis.

### Negatives (assumides)

- Un sol punt de fallada per procés: si la connexió compartida cau, totes les connexions WebSocket es tanquen amb 1013 alhora i es tornen a connectar.
- Subscriure's i deixar un canal es fa d'un en un a Redis (un lock per procés), amb un viatge d'anada i tornada per a cada canal nou. Amb el nombre d'usuàries del projecte no es nota.
- `PUBLISH` (i `PUBSUB NUMSUB`) compta processos subscrits, no sockets. L'outbox del xat directe només en mira si és zero (destinatari fora de línia → push, [[0034-outbox-xat-directe|ADR-0034]]), que no canvia; els tests que comptaven sockets s'han adaptat.
- Mentre la connexió compartida és oberta, subscriure's a una sala no necessita cap connexió nova: si Redis deixa d'acceptar-ne, les subscripcions continuen funcionant fins que es perd la compartida (llavors 1013 per a tothom). El test del criteri 11 de TG-63 s'ha adaptat a aquest comportament.
- Els missatges pendents d'un subscriptor lent ocupen memòria del procés, fins a `REDIS_PUBSUB_QUEUE_SIZE` per subscriptor.

## Alternatives descartades

- **Només pujar `max_connections`:** allunya el límit, però cada usuària continua ocupant unes quatre connexions i, en omplir-se el pool, l'API REST torna a caure.
- **Una connexió de pub/sub per WebSocket:** divideix per quatre el consum, però continua creixent amb les usuàries i compartint el pool.
- **Descartar els missatges d'un subscriptor lent:** perdria missatges sense que el client ho sabés.

## US de Taiga relacionades

- TG-663 (issue)

## Enllaços

- [[0030-protocol-websocket-i-revocacio-per-pub-sub]], [[0034-outbox-xat-directe]], [[0005-redis-nomes-com-a-cache-lazy]], [[0003-un-sol-proces-fastapi]]
- [[redis]], [[chat]]
