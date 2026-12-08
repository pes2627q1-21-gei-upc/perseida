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
