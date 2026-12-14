---
titol: "TG-865: la llista de xats s'amagava en tornar a llegir uns privats que havien fallat"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-865"]
font: "Review de la PR #318"
fase: review
capa: frontend
regressio: "frontend/src/features/chat/components/ChatRoomsScreen.test.tsx::keeps the group chats on screen while the private chats are asked for again"
commit: "76b6eb90"
llico: cap
etiquetes: [error-testing, frontend, chat]
---

# La llista de xats s'amagava en tornar a llegir uns privats que havien fallat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si els xats privats (o l'usuari actual) fallaven a la primera càrrega, es veien les sales amb l'avís. En tornar-ho a provar, la llista sencera es canviava per «Carregant» fins que la petició acabava.

## Causa

Una consulta de TanStack Query sense dades posa `error: null` quan es torna a demanar. La pantalla mirava només l'error actual per decidir que no calia esperar els privats.

`errorUpdateCount` no cobreix tots els casos: sense connexió la consulta queda en pausa i l'error el posa `offlineAware`, de manera que el comptador continua a 0 i la llista també desapareixia en recuperar la xarxa.

## Correcció

`ChatRoomsScreen` recorda que els privats ja han fallat (`directsFailed`) i manté les sales mentre es tornen a llegir.

## Test de regressió

`ChatRoomsScreen.test.tsx`: «keeps the group chats on screen while … asked for again» (privats i usuari actual) i «keeps the group chats on screen without connection, and while it comes back». Deixen la petició sense resposta i esperen que l'avís marxi abans de mirar la llista; esperar només que la petició surti donava un verd fals.

## Lliçó

Primera vegada que es registra. En provar un reintent, cal mirar la pantalla amb la petició encara pendent, no només el resultat.
