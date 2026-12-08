---
titol: "TG-66: review de la pila"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-66", "TG-793"]
font: "reviews d'oorbea a les PR #238, #239, #240, #248, #249, #250, #271 i #272 (08/12/2026)"
etiquetes: [sessio, offline, review]
---

# Sessió 2026-12-08 · TG-66: review de la pila

## Objectiu

Atendre els comentaris de la review de la cua offline.

## Què s'ha fet

- #239: l'esborrat és atòmic i, si falla, es torna a fer abans d'obrir la base.
- #240: una operació sense executor falla sense bloquejar la cua. La creació fusionada ja no s'endú `client_updated_at`.
- #248: un rebuig definitiu desfà el canvi optimista. La resposta desada del quiz es llegeix de la cua (a la capa 4a).
- #249: l'ADR del xat passa a ser la [[0046-xat-a-la-cua-persistent-del-client|0046]], acceptada.
- #250: test que no hi ha l'avís de reconnexió amb la connexió oberta.
- #271: la cache desa el que ja era carregat (`users.me`) i les llistes de xats i subscripcions ([[2026-12-08-tg-793-users-me-no-es-desava]]).
- #272: en reconnectar es torna a llegir tot i les cerques amb la posició no es desen.
- La PR #238 ja és a `develop` (`8e570965`) i GitHub ha rebasat la 2a i la 2b. La capa 3 s'hi enllaça amb una fusió, sense reescriure res. Els hashes del vault són els nous.

## Segona passada (review de saimonSaysClapYourHands)

- #239: si la marca de l'esborrat no es pot llegir o escriure, la base no es dona amb dades anteriors.
- #240 i #248: timeout de 120 min de la CI al vault i hashes de les notes. #248 i #249 es fusionen juntes.
- #249 i #250: la cua salta el tipus d'operació que ha d'esperar i continua amb la resta; «Reconnectant…» s'anuncia a iOS.
- #271: res no s'escriu a la cache després de l'esborrat ni es barreja entre persones.
- #272: text general per a una operació sense nom i catàleg de `STALE_WRITE` igual que l'app.
- Confirmat per la persona: un error reintentable esgotat queda `failed` (acordat amb el PO), el canvi del Test A, la llista blanca de la cache i no restaurar amb `userId` al primer render.
- La pila s'ha propagat amb fusions, sense reescriure res.

## Tercera passada (review de saimonSaysClapYourHands)

- #239: tancar la sessió sense connexió, pantalles sense dades i dos esborrats alhora ([[2026-12-08-tg-66-sense-connexio-tot-quedava-en-pausa]]).
- #240 i #248: un 401 no fa fallar l'operació i les escriptures renoven la sessió.
- #249: el xat encuat només surt amb una pantalla de xat oberta; queda a «Negatives» de l'ADR 0046, pendent d'acordar amb el PO.
- #271: entrar esborra les dades anteriors i les mutacions no es desen.
- #272: no es descarta el que s'està enviant, l'hora de la lectura es conserva i les llistes la mostren.

## Decisions preses

- Les publicacions amb foto no passen per la cua (excepció al criteri 2).
- Vegeu [[0046-xat-a-la-cua-persistent-del-client]] i [[frontend#Mode offline]].

## Canvis al vault

- [[frontend]], [[api]], [[00-index]], l'ADR 0046 i les notes d'errors amb hashes antics.

## Pendent / següents passos

- [ ] Pujar les capes i respondre els comentaris.
- [ ] Afegir a la US l'excepció de les publicacions amb foto.
- [ ] Prova manual en mode avió a Android i sense xarxa a la web (criteri 8).

## US de Taiga

- TG-66
