---
titol: "TG-361 · El composer del xat desapareix en enfocar el camp a Android"
tipus: error-testing
estat: obert
data: "2026-12-06"
us: ["TG-361"]
font: "Flux Maestro `chat` a l'emulador Android 34 (320x640) i en un Pixel 10 Pro amb Android 17"
fase: prova-manual
capa: frontend
regressio:
commit:
llico: cap
etiquetes: [error-testing, e2e, android, xat]
---

# El composer del xat desapareix en enfocar el camp a Android

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El flux `chat` toca `chat-message-input`, escriu «TG361 online» i espera `chat-send` habilitat, que no apareix. La captura mostra el teclat obert i el camp i el botó d'enviar no es veuen. La jerarquia d'Android **no conté** `chat-message-input` ni `chat-send` en aquest moment. Passa a l'emulador (API 34, 320x640, Gboard) i en un Pixel 10 Pro (Android 17).

## Causa

**No determinada.** Descartat: la xarxa i el login (el flux hi arriba), els selectors (existeixen i el toc funciona abans d'escriure) i el seed.

Intents, tots sense efecte visible al composer:

1. Configuració existent: `KeyboardAvoidingView` de React Native amb `behavior` indefinit fora d'iOS i `adjustResize` al manifest.
2. `behavior="height"`: el contenidor es va encongir només fins a y=583 amb el teclat des de y≈405.
3. `react-native-keyboard-controller` 1.22.7 (la que fixa Expo 58) amb `KeyboardProvider`: sense canvi. Aquest treball queda **fora de la PR**, a la branca local `backup/TG-361-keyboard-controller`.

## Correcció

Cap. El flux `chat` queda pendent i el workflow mòbil continua com a `.yml.draft`.

## Test de regressió

Pendent. El flux Maestro `chat` és la prova que ho detecta; no hi ha cap test unitari que reprodueixi el problema.

## Lliçó

Pendent de saber la causa. Cal investigar si el camp es desmunta en rebre el focus (per exemple per l'estat `canWrite` o per un remuntatge de la pantalla) abans de tocar el càlcul del teclat.
