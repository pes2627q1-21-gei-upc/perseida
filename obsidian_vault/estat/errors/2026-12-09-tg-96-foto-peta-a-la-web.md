---
titol: "TG-96: la foto d'una publicació petava en carregar-se a la web"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-96"]
font: "Prova manual de TG-96 a la web (Expo web contra l'API local, 09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/posts/components/PostItem.test.tsx"
commit: "9cd23142"
llico: cap
etiquetes: [error-testing, frontend, publicacions, imatges, web]
---

# TG-96: la foto d'una publicació petava en carregar-se a la web

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la web, en obrir la fitxa d'un esdeveniment amb una publicació amb foto, la foto es veia, però saltava «Cannot read properties of undefined (reading 'width')» a `PostItem.tsx`. En desenvolupament sortia la pantalla d'error d'Expo. En producció, la foto es quedava sempre en el marc de 4:3 i l'error quedava a la consola.

## Causa

`onLoad` de la foto llegia `nativeEvent.source.width`. Al mòbil, React Native hi posa `source`. En canvi, react-native-web passa a `onLoad` l'esdeveniment `load` del DOM, que no porta `source`: la mida és a `target.naturalWidth` i `target.naturalHeight`. El test només simulava l'esdeveniment del mòbil.

## Correcció

`loadedRatio()` llegeix la mida de `source` al mòbil i de `target.naturalWidth/naturalHeight` a la web. Amb una mida desconeguda o zero, es manté el marc de 4:3.

## Test de regressió

`PostItem.test.tsx` («TG-96 on the web takes the proportion from the loaded image, which has no source») dispara `load` amb la forma de l'esdeveniment de la web (`8630fb42`, en vermell amb el mateix error).

## Lliçó

Cap: el test nou cobreix la forma de l'esdeveniment de la web.
