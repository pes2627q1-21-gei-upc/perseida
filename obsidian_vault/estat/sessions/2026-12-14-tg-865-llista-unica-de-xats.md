---
titol: "Sessió 2026-12-14 · TG-865: llista única de xats en temps real (app)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-865"]
font: "Taiga: US TG-865, tasques #894, #895 i #896; branca feature/TG-865-llista-unica"
etiquetes: [sessio, frontend, chat, websocket]
---

# Sessió 2026-12-14 · TG-865: llista única de xats en temps real (app)

## Objectiu

Que la llista de xats s'actualitzi sola i reuneixi els xats privats i els de grup.

## Què s'ha fet

- La llista es torna a llegir amb `chat.activity` i `dm.message`, en enviar un missatge i en reconnectar.
- Xats privats i de grup a la mateixa llista, ordenats per l'últim missatge, amb el total de no llegits a la capçalera.
- Fora el botó «Actualitza», el botó «Converses», la seva pantalla i el formulari per identificador d'usuari.
- Prova manual a Chrome amb dos usuaris i el backend de TG-865 (stack E2E): un missatge de sala surt a la llista de l'altra persona en menys d'1 s i un de privat en uns 2 s, sense tocar res. No s'ha provat al mòbil.
- Arreglat un test del minijoc que aturava Stryker a la CI: [[2026-12-14-tg-865-dos-tests-amb-temporitzadors-falsos]].
- Review de la PR #318: la llista ja no s'amaga mentre es tornen a llegir els privats que havien fallat ([[2026-12-14-tg-865-la-llista-s-amaga-en-reintentar-els-privats]]) i avisa amb «Reconnecta» quan la connexió s'ha tancat ([[2026-12-14-tg-865-connexio-tancada-sense-avis-a-la-llista]]).

## Decisions preses

- Es retira la pantalla «Converses»; un xat privat nou s'obre des del perfil de la persona. Aprovada per la persona responsable.
- Connexió tancada: avís amb «Reconnecta», com a la sala, en lloc de reconnectar sola en estirar la llista; es veu també amb la llista buida. Aprovada per la persona responsable.
- Es manté el gest d'estirar per tornar a carregar: el criteri només demana treure el botó.

## Canvis al vault

- [[frontend]].

## Pendent / següents passos

- [x] Fusionar abans la PR del backend (#317, fusionada el 14/12/2026).

## US de Taiga

- TG-865
