---
titol: "TG-66: promeses sense marcar a useOutboxSync"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-66"]
font: "Quality Gate de SonarQube Cloud a develop (2026-12-14)"
etiquetes: [sessio, frontend, offline, sonarqube]
---

# Sessió 2026-12-14 · Promeses sense marcar a `useOutboxSync` (TG-66)

## Objectiu

Recuperar el Quality Gate de `develop`, en vermell per la fiabilitat del codi nou.

## Què s'ha fet

- SonarQube Cloud marcava dues crides a `drainLogged` de `useOutboxSync` (en tornar l'app a primer pla i en obrir-se el socket) com a promeses sense tractar.
- `drainLogged` ja captura l'error i el registra amb `OUTBOX_DRAIN_FAILED`: no hi havia cap error en execució. S'han marcat amb `void`, com ja es feia en recuperar la connexió.
- El comportament no canvia i no hi ha tests nous: els que hi havia ja comproven que un buidatge fallit no deixa cap rebuig sense tractar i que queda al registre.

## Decisions preses

- Cap. Vegeu [[0012-sonarqube-cloud-i-quality-gate]] i [[qualitat]].

## Canvis al vault

- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Comprovar que el Quality Gate de `develop` torna a ser verd després de fusionar la PR.

## US de Taiga

- TG-66
