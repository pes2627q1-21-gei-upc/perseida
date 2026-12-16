---
titol: "Sessió 2026-12-04: review de la PR #233, una connexió de pub/sub per procés (issue #663)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-663"]
font: "Reviews de la PR #233 (03/12/2026 i 05/12/2026); decisions de Manel (04/12/2026); codi a backend/app/infrastructure/cache/redis_subscriptions.py"
etiquetes: [sessio, sprint-3, redis, pubsub, backend, review]
---

# Sessió 2026-12-04 · Review de la PR #233 (issue #663)

## Objectiu

Atendre la review de la PR #233: el número de l'ADR, una carrera a la reconnexió i els errors no previstos del lector.

## Què s'ha fet

- Merge de `develop`. L'ADR passa a ser la [[0042-una-connexio-de-pub-sub-per-proces|ADR-0042]], perquè `develop` ja té la 0041 de TG-101. S'han actualitzat les referències a l'índex, [[redis]], [[0030-protocol-websocket-i-revocacio-per-pub-sub|ADR-0030]], la sessió del 02/12, el docstring, `.env.example` i els comentaris dels tests.
- `RedisSubscriptions._add`: si la connexió s'ha perdut mentre `subscribe` esperava Redis, no s'hi crea cap lector, la subscripció falla amb `PUBSUB_UNAVAILABLE` i la connexió vella es torna a tancar. Qualsevol excepció, encara que no sigui de Redis, es tradueix a `PUBSUB_UNAVAILABLE`.
- `_read` també captura els errors que no són de Redis: els registra, fa fallar els subscriptors i tanca la connexió. `_shut` tanca la connexió acabi com acabi el lector.
- Tres tests unitaris en vermell abans del fix (ADR-0028).
- 05/12: review de Simona (i punt no bloquejant de Raquel). `_unsubscribe` també captura qualsevol excepció, no només `RedisError`/`OSError`, tal com diu l'ADR-0042. Un `AttributeError` de redis-py, si la connexió es tanca mentre `unsubscribe` espera, ja no surt cru de la tasca de fons: fa fallar els subscriptors i tanca la connexió. Test unitari en vermell abans del fix.

## Problemes trobats

- La carrera no s'ha pogut reproduir amb Redis real en local (Windows i Docker Desktop), ni tan sols sense el fix: la finestra depèn de la latència. Els tests unitaris la reprodueixen de manera determinista amb un `subscribe` retingut.

## Decisions preses

- L'ADR de pub/sub es queda la 0042 i la de les imatges de les publicacions (TG-96, encara en local) passa a la 0043 (Manel, 04/12/2026).

## Canvis al vault

- [[0042-una-connexio-de-pub-sub-per-proces]]: connexió perduda a mig subscribe i errors no previstos.

## Pendent / següents passos

- [ ] Repetir la prova de càrrega de l'Sprint 2 (26/11) amb el canvi desplegat.

## US de Taiga

- TG-663
