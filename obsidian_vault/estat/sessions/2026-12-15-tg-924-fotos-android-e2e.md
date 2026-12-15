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

- Creat a Taiga la US TG-924 i, amb autorització de la persona, les quatre subtasques TG-925–TG-928. La US és `In progress`.
- Afegit el volum efímer `e2e_media` al Compose E2E. El servei puntual `media-init` assigna el directori buit a l'uid 1001 de l'API; el gateway només el munta en lectura.
- Afegida a Nginx E2E la ruta `/media/` i les mateixes capçaleres de seguretat que la configuració de producció.
- Documentat l'entorn E2E i la prova negativa/recuperació als README d'Infra, la guia E2E i la nota del component Nginx.
- Afegides proves de regressió a `PostItem.test.tsx` per a fotos verticals, horitzontals, quadrades i molt allargades. La implementació existent conserva `contain` i limita l'alçada de la targeta a 320 px.
- Confirmat que el backend limita cada fitxer a 5 MiB, recodifica amb un costat màxim de 2.048 px i rebutja més de 60 megapíxels abans de descodificar. No hi ha un límit independent de proporció.
- Compilat un APK E2E release ARM64 en un contenidor Docker temporal.

## Decisions preses

- Sense canvis al Compose/API de producció ni al contracte de l'API; el volum i el gateway de fotos són exclusius de l'entorn E2E.
- No s'ha afegit un tall de proporció al backend: la targeta existent manté la proporció amb `contain` i té un màxim de 320 px d'alçada. Les proves cobreixen que una foto extrema no desbordi la feed.

## Verificacions

- `PostItem.test.tsx`: 29 proves correctes en un contenidor Docker amb dependències aïllades; inclou els quatre casos TG-924.
- `docker compose -f infra/docker-compose.e2e.yml config --quiet`: correcte.
- Compose E2E iniciat amb el gateway; l'API pot escriure al volum amb uid 1001. La petició de la foto de prova retorna 200 i `nginx -t` és correcte.
- Prova negativa: amb la ruta `/media/` temporalment desactivada, la foto retorna 404 i `/api/health` retorna 200. Restaurada la ruta, la mateixa foto torna a retornar 200 sense republicar. S'ha eliminat el fitxer de prova.
- `git diff --check`: correcte.
- No s'ha completat la prova manual al Pixel: durant la compilació el dispositiu ha passat a `offline` i després ha desaparegut d'ADB. Abans de desconnectar-se, `stay_on_while_plugged_in` valia `15`; l'ajust no s'ha modificat.

## Canvis al vault

- [[proves-e2e]]
- [[nginx-proxy-manager]]
- Aquesta nota de sessió.
- [[2026-12-15-tg-924-volum-e2e-root-impedia-escriure-fotos]]
- [[2026-12-15-tg-924-docker-jest-sense-dependencies-expo]]

## Pendent / següents passos

- Completar al Pixel 10 Pro la pujada i reobertura de fotos, i la comprovació amb la ruta `/media/` absent i restaurada, quan el dispositiu torni a estar connectat per USB.
- Aturar el Compose E2E i eliminar-ne els volums efímers, així com els artefactes Docker temporals TG-924.
- Comprovar l'estat de les subtasques TG-925–TG-928 a Taiga quan la validació manual sigui completa.

## US de Taiga

- TG-924
- Subtasques: TG-925, TG-926, TG-927 i TG-928.
