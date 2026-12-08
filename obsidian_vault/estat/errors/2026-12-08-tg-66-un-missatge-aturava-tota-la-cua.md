---
titol: "Un missatge de xat amb el socket tancat aturava tota la cua"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-66"]
font: "review de saimonSaysClapYourHands a les PR #249 i #250 (08/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/outbox.test.ts"
commit: "463d3195"
llico: cap
etiquetes: [error-testing]
---

# El quiz i les altres escriptures no sortien fins a obrir un xat

## Símptoma

Amb un missatge a la cua i fora de les pantalles de xat, en tornar la connexió no s'enviava res del que s'havia fet després.

## Causa

El motor agafava sempre la fila més antiga i parava si `canSend` era fals, o després d'un `SEND_UNCERTAIN` esgotat. El socket només es manté obert amb una pantalla de xat.

## Correcció

El tipus d'operació que ha d'esperar se salta en aquell buidatge i la cua continua ([[0046-xat-a-la-cua-persistent-del-client]]).

## Test de regressió

`frontend/src/shared/offline/outbox.test.ts`: «an operation that has to wait does not stop the other kinds». També `frontend/src/features/direct-chat/outboxQueue.test.ts`.

## Lliçó

Els tests d'una cua compartida han de barrejar tipus d'operació, no provar-ne només un.
