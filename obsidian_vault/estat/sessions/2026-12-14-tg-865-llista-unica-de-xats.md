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

## Decisions preses

- Es retira la pantalla «Converses»; un xat privat nou s'obre des del perfil de la persona. Aprovada per la persona responsable.
- Es manté el gest d'estirar per tornar a carregar: el criteri només demana treure el botó.

## Canvis al vault

- [[frontend]].

## Pendent / següents passos

- [ ] Fusionar abans la PR del backend: sense `chat.activity`, els missatges de grup d'altres persones només surten a la llista en tornar-la a obrir o en reconnectar.

## US de Taiga

- TG-865
