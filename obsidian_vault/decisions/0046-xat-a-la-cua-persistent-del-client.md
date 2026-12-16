---
titol: "Xat a la cua persistent del client"
tipus: adr
estat: acceptada
data: "2026-12-05"
us: ["TG-66", "TG-792"]
font: "Taiga TG-66, tasca #792 (6/9); decisions de Raquel (05/12/2026) sobre l'estat uncertain, l'ordre global, la cua de socketClient, el límit de 3 intents, resourceKey = sala, el web sense COOP/COEP, els reintents (cua), el compositor sense connexió i el SEND_UNCERTAIN esgotat; revisió de la PR 4 (05/12/2026); branca feature/TG-66-4-xat"
etiquetes: [adr, frontend, offline, xat, sincronitzacio]
---

# ADR-0046 · Xat a la cua persistent del client

> [!note] Relació amb altres ADR
> Aquesta ADR és del client. No és [[0034-outbox-xat-directe|ADR-0034]], que és la outbox transaccional del servidor per al xat directe. Amplia [[0011-client-offline-sqlite-last-write-wins]] al xat i actualitza el que [[0030-protocol-websocket-i-revocacio-per-pub-sub]] diu de la cua en memòria del client.

## Context

Fins a la PR 3 del TG-66, els missatges del xat (sala d'esdeveniment, sortida i conversa directa) s'enviaven pel socket des de `useLiveConversation`. Les bombolles pendents eren estat de React i la cua d'enviaments era la de `socketClient` (màxim 50 enviaments, tres intents i després `SEND_UNCERTAIN`), en memòria. Si es tancava l'app abans de la confirmació del servidor, el missatge es perdia.

El servidor ja deduplica els missatges pel `client_message_id`: el xat ho fa amb una unique `(author_id, client_message_id)` i la conversa directa amb una unique `(sender_id, client_message_id)`. Un reintent amb el mateix id no crea un duplicat.

## Decisió

1. **Els missatges passen pel motor de la cua** de `shared/offline` (ADR-0011). `send` encua una fila `chat.message` o `dm.message` amb `idempotencyKey = client_message_id` i `resourceKey = transportTarget` (la sala o la conversa), i drena de seguida si el socket és `open`.
2. **Executors fora de React** (`features/chat/outbox.ts`, `features/direct-chat/outbox.ts`), com els de les altres features. Envien el frame amb `socketClient.send` i l'ack el rep el hook, que afegeix el missatge a l'historial.
3. **Els reintents els fa la cua, no el socket.** Els enviaments de la cua fan un sol intent al socket (`socketClient.send(frame, {attempts: 1})`). Així no hi ha un doble reintent niat: com a molt tres transmissions per missatge.
4. **Límit de tres intents només per al xat** (`maxAttempts: 3`). Després d'un error reintentable, la fila passa a `failed` amb el seu codi. Events, sortides, posts i quiz no canvien.
5. **Reintentabilitat per estat HTTP.** El backend no envia cap flag `retryable`: `toAppError` (`problemToAppError`) la calcula per estat (408, 429 i 5xx són reintentables). Un 429 és reintentable. Els executors no miren el codi HTTP.
6. **`SEND_UNCERTAIN` esgotat no és `failed`.** Un error que pot haver desat el missatge (sense resposta, o `SEND_UNCERTAIN`) esgotat els intents es desa com a `pending` amb `attempts` 0, i es reenvia amb el mateix `client_message_id` quan el socket torna a `open` (o en tornar al primer pla o a la connexió). Els altres errors reintentables esgotats sí passen a `failed`.
7. **Els rebutjos mantenen els seus efectes** (`NOT_SUBSCRIBED`, `FORBIDDEN`, `ACCOUNT_*`): el hook escolta l'esdeveniment `failed` de la seva sala. Un `NOT_SUBSCRIBED` es converteix en error no reintentable (conservant `status` i `correlationId`) perquè el motor el marqui `failed` a l'instant i el hook torni a unir-se a la sala.
8. **Les bombolles es llegeixen de la cua**, no de l'estat de React, així que sobreviuen a un reinici. `sending` i `pending` es mostren com a `sending`; `failed` mostra el codi i ofereix «Reintenta» si el codi no és dels de `PERMANENT_CODES` (client). `retry` i `discard` criden el motor.
9. **Ordre d'esdeveniments:** en un enviament reeixit, primer s'esborra la fila i després s'emet `sent`. Cap subscriptor que rellegeix la BD veu la bombolla com a `sending` quan el missatge ja és a l'historial. Un subscriptor que llança no talla els altres (try/catch per subscriptor).
10. **Un disparador nou drena la cua** quan el socket passa a `open` (`useOutboxSync`, via `subscribeToSocketState`).
11. **L'estat `uncertain` desapareix de la UI.** Un error que pot haver desat el missatge es mostra com a `sending`. El botó de reintent manual desapareix.
12. **El compositor no es desactiva sense connexió**, al xat de sala ni al directe (al directe ho completa la capa 4b). El missatge s'encua i es mostra com a «s'està enviant». Ara mateix, sense connexió, el text de reconnexió és un avís `polite` (WCAG 4.1.3) al `ConnectionNotice` i a l'avís del xat directe.
13. **El socket es reté mentre hi ha missatges de xat a la cua** (`useQueuedChatSocket`, a `(app)/_layout.tsx`; review de la PR #249, 09/12/2026). Si hi ha una fila `chat.message` o `dm.message` pendent i hi ha connexió, es fa `retainSocket` i, per als de sala, `subscribe(room)` (el servidor només accepta un missatge d'una sala on s'ha entrat). S'allibera quan la cua en queda buida. Així el missatge surt en recuperar la connexió o en obrir l'app sense entrar a cap xat (criteri 3). El disparador de la decisió 10 el drena quan el socket passa a `open`.
14. **`dm.typing` no canvia:** és efímer i mai s'encua (`sendEphemeral`).
15. **`socketClient` no es substitueix.** La seva cua en memòria es conserva com a capa de transport, sense reintents per als enviaments de la cua. La persistència és del motor.
16. **Ordre FIFO, sense bloquejar la resta.** Un missatge que reintenta amb espera atura les escriptures que hi ha darrere mentre duren els intents. En canvi, si el socket no és `open` o un `SEND_UNCERTAIN` ha esgotat els intents, el motor salta aquell tipus d'operació (cap missatge posterior del mateix tipus surt, així que l'ordre dins de cada sala es manté) i continua amb la resta (review de la PR #249, 08/12/2026).

## Conseqüències

### Positives

- Un missatge enviat sense connexió surt en reconnectar i sobreviu a un reinici (SQLite a mòbil i a la web amb aïllament).
- Un ack perdut no duplica res: el reenviament porta el mateix `client_message_id`.
- Una sola implementació de reintents i de cua per a totes les escriptures offline.

### Negatives (assumides)

- **Ordre global:** un missatge de xat en reintent amb espera atura les escriptures d'altres features fins que s'esgoten els intents.
- **Web sense aïllament entre orígens** (Safari, sense COOP/COEP): el magatzem és en memòria i la cua no sobreviu a un reinici. Acceptat per la persona (05/12/2026) i documentat aquí; es tanca quan la web tingui SQLite.
- **Timeout amb socket obert:** un ack perdut sense desconnexió deixa el missatge `sending` fins al següent `open`, foreground o online. No es força cap reconnexió.
- **El xat encuat només surt amb una pantalla de xat oberta:** si la connexió torna, o s'obre l'app, sense entrar a cap xat, els missatges esperen `pending`. No compleix del tot el criteri 3 de TG-66 i cal acordar-ho amb el PO. Decidit per la persona a la review de les PR #249 i #250 (08/12/2026).
- **`PERMANENT_CODES` és una llista al client.** El servidor no indica la reintentabilitat per al client; es decidirà en una PR futura si cal.

## Alternatives descartades

- **Mantenir només la cua en memòria de `socketClient`:** perd els missatges en tancar l'app. És el problema que la US resol.
- **Una outbox pròpia del xat:** duplicaria el motor i els reintents de [[0011-client-offline-sqlite-last-write-wins]].
- **Cua per canal (una per sala):** ordre per sala en lloc de global. És un canvi gran al motor; la persona va preferir l'ordre global.
- **Retenir el socket mentre hi ha missatges a la cua:** lliga el motor al transport i manté una connexió oberta sense cap pantalla de xat.
- **Permetre enviaments concurrents dins d'una sala:** trenca l'ordre dels missatges i obliga a canviar el contracte del motor.
- **Reintents al socket i a la cua alhora:** fins a nou transmissions per missatge.

## US de Taiga relacionades

- TG-66 (criteris 2, 3 i 4), tasca #792 (6/9, frontend).

## Enllaços

- [[0011-client-offline-sqlite-last-write-wins]]
- [[0030-protocol-websocket-i-revocacio-per-pub-sub]]
- [[0034-outbox-xat-directe]]
- [[frontend#Mode offline]]
- [[frontend#Temps real: connexió WebSocket compartida (TG-64)]]
- [[2026-12-05-tg-66-pr4-xat]]
