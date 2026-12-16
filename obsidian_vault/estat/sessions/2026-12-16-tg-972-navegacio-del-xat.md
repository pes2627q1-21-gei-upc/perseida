---
titol: "TG-972: navegació del xat"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-972"]
font: "Issue TG-972 i prova manual de Raquel"
etiquetes: []
---

# Sessió 2026-12-16 · navegació del xat

## Objectiu

Arreglar la sala de xat que tornava a sortir en anar a la pestanya Xat i l'error que no marxava després de subscriure's.

## Què s'ha fet

- La icona de Xat mostra sempre la llista.
- Cada visita munta la sala de nou.
- El missatge de sala refusada ja no diu «Ja» (ca, es, en).
- Un esdeveniment acabat es mostra com a «Finalitzat» i no es pot seguir (`hasEnded`).

## Decisions preses

Cap ADR.

## Canvis al vault

- [[2026-12-16-tg-972-la-pestanya-xat-obre-una-sala-antiga]]

## Pendent / següents passos

- [ ] Verificar a la CI el test `chatTabStale`.
- [ ] Verificar a la CI els tests amb dates passades: els esdeveniments acabats ara es mostren com a «Finalitzat» i no es poden seguir.
- [ ] Reproduir el pas «enrere des de la fitxa» de la issue TG-972.

## US de Taiga

- TG-972
