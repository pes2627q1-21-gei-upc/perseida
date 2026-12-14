---
titol: "TG-866: les accions del detall semblen text pla al Pixel"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Prova manual al Pixel amb APK E2E local"
fase: prova-manual
capa: frontend
regressio: "frontend/src/shared/ui/QuietButton.test.tsx; frontend/src/features/events/components/EventSheet.test.tsx"
commit: "6def396b, cbce7afd"
llico: skill
etiquetes: [error-testing, frontend, esdeveniments, android, accessibilitat]
---

# TG-866: les accions del detall semblen text pla al Pixel

## Símptoma

En una APK E2E local instal·lada al Pixel, «Afegeix al calendari» i «Sortides d'aquest esdeveniment» es veuen com a text pla, sense una vora perceptible. El detall es pot desplaçar fins al final des de l'agenda i des del mapa.

## Causa

En producció nativa, la integració `cssInterop` de NativeWind processa el `style` funcional de `Pressable` com un objecte i el deixa buit. A Jest, el wrapper de producció no s'aplica; per això els tests veien els estils declarats mentre el Pixel no els pintava. El botó de tancar feia servir el mateix patró i perdia també la geometria tàctil.

## Correcció i test de regressió

`QuietButton` i el tancament mantenen un `Pressable` amb geometria estàtica i pinten la superfície en una `View` interior amb estil objecte. Els tests cobreixen superfície, mida, focus i pulsació. Una comparació al Pixel amb una APK neta ha reproduït la fallada i ha confirmat que la vista interior mostra vores, fons i espaiat; la navegació a les sortides funciona. Amb l'APK final s'ha comprovat també el tancament tocant a la vora de l'àrea tàctil.

## Lliçó

Els estils declarats en tests de components no demostren que un control sigui visible en una build nativa de producció. Amb aquesta versió de NativeWind, evita posar un callback `style` directament a `Pressable`; comprova el resultat en dispositiu i conserva els estats i la semàntica accessibles.
