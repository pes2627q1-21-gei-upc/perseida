---
titol: "Sessió TG-924: fotos Android a l'entorn E2E"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-924"]
font: "Pla aprovat; Taiga TG-924 i subtasques TG-925–TG-928; AGENTS.md"
etiquetes: [sessio, testing, e2e, android, imatges]
---

# Sessió 2026-12-15 · Fotos Android a l'entorn E2E

## Objectiu

Implementar el pla aprovat de TG-924: servir fotos desades per l'API E2E al gateway, cobrir proporcions i alçada de les fotos i documentar la prova en un Pixel 10 Pro.

## Què s'ha fet

- Creat a Taiga la US TG-924 i les quatre subtasques autoritzades TG-925–TG-928.
- Afegit el volum efímer `e2e_media` al Compose E2E. El servei puntual `media-init` assigna el directori buit a l'uid 1001 de l'API; el gateway només el munta en lectura.
- Afegida a Nginx E2E la ruta `/media/` i les mateixes capçaleres de seguretat que la configuració de producció.
- Documentat l'entorn E2E i la prova negativa/recuperació als README d'Infra, la guia E2E i la nota del component Nginx.
- Afegides proves de regressió a `PostItem.test.tsx` per a fotos verticals, horitzontals, quadrades i molt allargades. La implementació existent conserva `contain` i limita l'alçada de la targeta a 320 px.
- Confirmat que el backend limita cada fitxer a 5 MiB, recodifica amb un costat màxim de 2.048 px i rebutja més de 60 megapíxels abans de descodificar. No hi ha un límit independent de proporció.
- La prova manual va trobar que l'Expo SDK 58 rebutja les parts FormData antigues de React Native (`Unsupported FormDataPart implementation`). El codi mòbil ara crea un `File` d'Expo FileSystem a partir de l'URI, compatible amb `Blob`; s'ha afegit una prova de regressió.
- Compilat un APK E2E release ARM64 en un contenidor Docker temporal i instal·lat al Pixel 10 Pro connectat.

## Decisions preses

- Sense canvis al Compose/API de producció ni al contracte de l'API; el volum i el gateway de fotos són exclusius de l'entorn E2E.
- No s'ha afegit un tall de proporció al backend: la targeta existent manté la proporció amb `contain` i té un màxim de 320 px d'alçada. Les proves cobreixen que una foto extrema no desbordi la feed.
- Les comprovacions al mòbil fan servir imatges sintètiques i volums E2E efímers.

## Verificacions

- `PostItem.test.tsx`: 29 proves correctes en un contenidor Docker; inclou els quatre casos TG-924.
- `posts.test.ts`: 7 proves correctes; `tsc --noEmit` i ESLint per als fitxers mòbils modificats correctes.
- `docker compose -f infra/docker-compose.e2e.yml config --quiet` i `nginx -t`: correctes.
- Compose E2E iniciat amb el gateway; l'API pot escriure al volum amb uid 1001. La petició d'una foto sintètica retorna 200.
- Prova negativa: amb la ruta `/media/` temporalment desactivada, la foto retorna 404 i `/api/health` retorna 200. Restaurada la ruta, la mateixa foto torna a retornar 200 sense republicar. S'ha eliminat el fitxer de prova de gateway.
- Al Pixel 10 Pro, quatre fotos sintètiques (vertical, horitzontal, quadrada i molt allargada) s'han publicat amb `POST` 201; els fitxers han respost `GET` 200 i s'han vist al feed mantenint orientació i proporció. La foto molt allargada queda limitada a 320 dp d'alçada.
- S'ha tornat a obrir el feed per comprovar que les fotos es carreguen des de `/media/` sense tornar-les a publicar.
- No s'ha canviat `stay_on_while_plugged_in`: el valor inicial i final és `15`.
- `git diff --check`: correcte.

## Canvis al vault

- [[proves-e2e]]
- [[nginx-proxy-manager]]
- [[2026-12-15-tg-924-volum-e2e-root-impedia-escriure-fotos]]
- [[2026-12-15-tg-924-docker-jest-sense-dependencies-expo]]
- [[2026-12-15-tg-924-expo-fetch-no-accepta-rn-formdata-objecte]]
- Aquesta nota de sessió.

## Pendent / següents passos

- Netejats el Compose E2E, els volums temporals, els contenidors i la imatge de construcció de Docker, els APK temporals, les fotos de prova del Pixel i la instal·lació E2E. S'ha eliminat `adb reverse`; l'ajust del dispositiu continua a `15`.
- TG-925–TG-928 i TG-924 són a `Ready for test`. La PR a `develop` i la CI resten pendents; TG-924 no passa a `Done` fins després de la revisió i integració.

## US de Taiga

- TG-924 — `Ready for test`.
- Subtasques TG-925, TG-926, TG-927 i TG-928 — `Ready for test`.
