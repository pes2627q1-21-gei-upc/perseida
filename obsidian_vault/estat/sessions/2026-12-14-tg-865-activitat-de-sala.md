---
titol: "Sessió 2026-12-14 · TG-865: avís d'activitat de sala (backend)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-865"]
font: "Taiga: US TG-865, tasques #893 i #896; branca feature/TG-865-xat-temps-real"
etiquetes: [sessio, backend, chat, websocket]
---

# Sessió 2026-12-14 · TG-865: avís d'activitat de sala (backend)

## Objectiu

Que la llista de xats sàpiga que hi ha un missatge nou en una sala sense refrescar.

## Què s'ha fet

- `ChatRepository.member_ids(target)`: subscriptores de l'esdeveniment o participants de la sortida.
- `ApprovedMessagePublisher` envia `chat.activity` pel canal privat de cada membre després de difondre el missatge aprovat. Si falla, registra un avís.
- Tests unitaris i d'integració (PostgreSQL, Redis i WebSocket). Els sockets de `Harness.connect` descarten la trama nova, com ja feien amb `moderation.status` ([[2026-12-08-tg-81-trama-nova-trencava-tests-ws]]).

## Decisions preses

- Trama pel canal privat i no unir la llista a totes les sales: [[0030-protocol-websocket-i-revocacio-per-pub-sub#Actualització (TG-865)]]. Aprovada per la persona responsable.

## Canvis al vault

- [[0030-protocol-websocket-i-revocacio-per-pub-sub]], [[chat]] i [[redis]].

## Pendent / següents passos

- [ ] App: llista única que es torna a llegir amb `chat.activity` (tasques #894 i #895, en una altra PR).

## US de Taiga

- TG-865
