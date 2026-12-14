---
titol: "TG-865: la llista de xats deixava d'actualitzar-se sense avisar quan la connexió es tancava"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-865"]
font: "Review de la PR #318"
fase: review
capa: frontend
regressio: "frontend/src/features/chat/components/ChatRoomsScreen.test.tsx::says so over the list and opens it again from the button"
commit: "9ddd43d4"
llico: cap
etiquetes: [error-testing, frontend, chat, websocket]
---

# La llista de xats deixava d'actualitzar-se sense avisar quan la connexió es tancava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Quan el socket queda `closed` (reintents esgotats, massa connexions o sessió no vàlida), la llista ja no es posa al dia i res no ho indica. Estirar-la la rellegeix per HTTP, però no torna a obrir el socket.

## Causa

`closed` és un estat final: només en surt amb `reconnect()`, que només cridaven les pantalles de conversa. Els tests de la llista només provaven `open` i `reconnecting`.

## Correcció

`ConnectionClosedNotice` a la capçalera de la llista, amb el text i el botó «Reconnecta» de la sala. Es mostra amb `closed` i un error: abans que el primer consumidor l'obri, el socket també és `closed`, però sense error.

## Test de regressió

`ChatRoomsScreen.test.tsx`, bloc «ChatRoomsScreen when the live connection is closed (TG-865)».

## Lliçó

Primera vegada que es registra. Una pantalla que depèn del socket ha de provar els quatre estats de `SocketStatus`.
