---
titol: "TG-832: l'atribut credentialless de l'iframe de l'APOD no arribava al DOM"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-832", "TG-66"]
font: "Prova a Chrome de l'export web servit amb el static.conf real i el login de prova (09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/apod/components/ApodVideo.web.test.tsx (credentialless és true)"
commit: "a03d57da"
llico: cap
etiquetes: [error-testing]
---

# L'atribut `credentialless` de l'iframe de l'APOD no arribava al DOM

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A Chrome, amb la pàgina aïllada (`crossOriginIsolated === true`), l'iframe del vídeo de YouTube de l'APOD es queda bloquejat (icona de pàgina trencada), tot i que Chrome sí suporta iframes `credentialless`. A l'iframe del DOM no hi havia ni l'atribut ni la propietat `credentialless`.

## Causa

TG-66 passava `credentialless: ''` a l'iframe. React 19 (`react-dom` 19.3.0) tracta `credentialless` com un atribut booleà: només l'escriu si el valor és cert i amb `''` l'elimina. El test unitari fa servir el renderitzador natiu i només veia la prop (`''`), de manera que passava sense que l'atribut arribés a un navegador.

## Correcció

`{...{ credentialless: true }}`. El test espera `true`, i no `''`.

## Test de regressió

`ApodVideo.web.test.tsx`: `credentialless` és `true`. Comprovat a Chrome amb l'export real: amb `true` el reproductor carrega i, amb la prop absent, queda bloquejat.

## Lliçó

Cap canvi de skills. Els tests amb el renderitzador natiu no veuen el DOM: una política del navegador (COEP, CSP, atributs d'iframe) només es comprova en un navegador amb el `static.conf` real. Això ho va trobar la prova manual, i no la CI.
