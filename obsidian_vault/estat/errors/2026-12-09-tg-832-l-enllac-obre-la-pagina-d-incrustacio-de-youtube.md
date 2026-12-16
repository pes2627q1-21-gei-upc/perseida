---
titol: "TG-832: l'enllaç al vídeo obre la pàgina d'incrustació de YouTube i dona l'error 153"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-832"]
font: "Prova manual de l'autor a Firefox amb l'export web servit amb el static.conf real (09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/apod/components/ApodVideo.web.test.tsx (enllaç a /watch?v=)"
commit: "feabe2c2"
llico: cap
etiquetes: [error-testing]
---

# L'enllaç al vídeo obre la pàgina d'incrustació de YouTube

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A Firefox, el botó «Obre el vídeo en una pestanya nova» obre `youtube.com/embed/<id>` i YouTube mostra «Error de configuració del reproductor de vídeo» (error 153).

## Causa

L'URL de l'APOD és la d'incrustació, que només funciona dins d'un iframe. El botó l'obria com a pàgina principal. El test només comprovava que `Linking.openURL` rebia l'URL del vídeo, no que fos una pàgina que es pogués obrir. A Chrome també hi passava: es va comprovar que la pestanya s'obria, però no què hi sortia.

## Correcció

`watchUrl` converteix `/embed/<id>` en `https://www.youtube.com/watch?v=<id>` (sense paràmetres d'incrustació); qualsevol altra URL es deixa igual.

## Test de regressió

`ApodVideo.web.test.tsx`: l'URL d'incrustació, amb i sense paràmetres, obre la pàgina `/watch?v=`.

## Lliçó

Cap canvi de skills. Si una prova manual obre una pestanya, s'ha de mirar el que hi surt i no només que s'hagi obert.
