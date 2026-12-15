---
titol: "TG-924 · Expo fetch rebutjava les parts FormData antigues a Android"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-924"]
font: "Prova manual de pujada de fotos al Pixel 10 Pro amb l'APK E2E"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/posts/api/posts.test.ts::TG-924 sends a phone photo as an Expo File Blob so Expo fetch accepts the multipart part"
commit: "7b1283c43 (test) → 9a5c64969 (fix)"
llico: cap
etiquetes: [error-testing, frontend, android, expo, imatges]
---

# Expo fetch rebutjava les parts FormData antigues a Android

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En publicar una foto des del selector natiu del Pixel 10 Pro, la crida fallava abans d'arribar a l'API amb `Unsupported FormDataPart implementation`. Les publicacions de text continuaven funcionant.

## Causa

El codi passava a `FormData` un objecte amb `uri`, `name` i `type`, patró històric de React Native. La implementació `fetch` d'Expo SDK 58 requereix una part que implementi `Blob`.

## Correcció

Per a Android/iOS, el client crea `new File(image.uri)` amb `expo-file-system`, que implementa `Blob`, abans d'afegir la imatge a `FormData`. Al web es continua enviant l'objecte `File` del navegador.

## Test de regressió

`posts.test.ts` verifica que la foto del dispositiu s'envia com un Expo `File` compatible amb `Blob`. Les set proves de la suite passen. Al Pixel, quatre imatges sintètiques de proporcions diferents van retornar `201` al feed i `200` en carregar el fitxer de media. També s'han pujat al feed de l'esdeveniment imatges vertical, horitzontal i quadrada; la llista es va recarregar i s'han vist conservant les proporcions.

## Lliçó

`cap`: el client mòbil ha d'enviar a `fetch` una part FormData compatible amb `Blob`; no es pot assumir que l'objecte `{ uri, name, type }` de React Native sigui compatible amb la implementació d'Expo.
