---
titol: "Sessió 2026-12-04: servei de moderació al Compose i mesura de càrrega (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-101"]
font: "US TG-101 (#513); branca feature/TG-101-moderation-compose, commits edae8886 a c09efa90"
etiquetes: [sessio, moderacio, docker, ci]
---

# Sessió 2026-12-04 · Compose i mesura de càrrega de la moderació

## Objectiu

Posar `moderation` al Docker Compose i preparar la mesura de càrrega (tasca 4 de 7 de TG-101). Continua [[2026-12-03-tg-101-imatge-moderacio]].

## Què s'ha fet

- Servei real al Compose, amb límits i healthcheck: `edae8886`, `01479b05`, `65d2b4bd`, `950acc02`.
- Script i guia de mesura amb veredicte: `55a1abb9`, `adca8f52`, `8650b931`, `3f117dc8`.
- Aturada i neteja davant d'interrupcions, ordres encallades i sortida bloquejada: `aba4a047`, `83a21902`, `fc416e4c`, `1339705f`, `3f4fdccf`, `9c4938f2`, `259ecd7a`, `c09efa90`.
- En documentar (en local): `test_moderation_compose.py` (33 tests) i `test_measure_moderation.py` (63 tests) en verd.
- Fins a aquest punt, proves de càrrega només en local.

- Primer intent a la VM: l'script va sortir amb «No es pot llegir memory.peak» sense mesurar (kernel 5.15). Test en vermell `afaa5fdd`; correcció de l'script i de la guia per jutjar la memòria amb `max` de `memory.events` i un límit de 2252 MiB. En verd: `test_measure_moderation.py` (69 tests) i `test_moderation_compose.py` (33 tests). Prova local amb Docker (`--without-api --texts 10`): codi 1, `max` 1692, 61 peticions sense errors, cap contenidor restant.
- Mesura a la VM (15:44-16:03 CET, script de `88ab2a2c`): «no compleix» només per `memory` (`max` 447), sense OOM, reinicis ni peticions fallides (251 de 251). Dades a [[moderation]].

## Decisions preses

Cap ADR nova ni canvi a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. L'equip ha concretat com es mesura el criteri 3 de la US; vegeu «Mesura de càrrega i criteri de memòria» a [[moderation]]. Aprovat després: sense `memory.peak`, límit mesurat de 2252 MiB, `max` igual a 0 i sense la xifra del pic. Després de mesurar: el criteri 3 queda **no complert**; no es canvien límit, criteri ni ADR; no bloqueja fusionar la PR (producció no arrenca `moderation`) i la tasca #513 no es dona per acabada.

Decisions posteriors de l'equip (04/12/2026, comunicades per la persona responsable):

- Criteri 3 redefinit: sense OOM, reinicis ni errors, i la VM sempre amb almenys 500 MiB disponibles. La mesura del dia el compleix; l'script i la US a Taiga encara no s'han adaptat. Detall i matisos a [[moderation]].
- El backend enviarà les peticions de moderació d'una en una (tasca 5/7, sense implementar).
- Provisional, no tancat: la imatge arribarà a producció copiada a mà.

## Canvis al vault

- [[moderation]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]: notes amb la mesura i les decisions posteriors, sense canviar la Decisió.
- [[arquitectura-fisica]]: també la limitació sobre la memòria mesurada a la VM.
- [[testing]]: dues lliçons de causes repetides i la dels dobles d'infraestructura, com a convenció.
- [[2026-12-03-tg-101-test-imatge-amb-falsos-verds]]: enllaç a la convenció.
- [[2026-12-04-tg-101-test-del-compose-amb-falsos-verds]]
- [[2026-12-04-tg-101-pic-de-memoria-segons-la-cache]]
- [[2026-12-04-tg-101-marge-de-memoria-mal-calculat]]
- [[2026-12-04-tg-101-servei-viu-en-interrompre-la-mesura]]
- [[2026-12-04-tg-101-vigilancia-encallada-amb-docker]]
- [[2026-12-04-tg-101-avisos-bloquejaven-la-neteja]]
- [[2026-12-04-tg-101-mesura-sense-memory-peak]]

## Pendent / següents passos

- [ ] Canviar el criteri 3 a la US de Taiga. El criteri 10 té les mesures preses i anotades.
- [ ] Adaptar `measure_moderation.py` al criteri redefinit (encara aplica `max` igual a 0); sense data decidida.
- [ ] Revisar el criteri quan el servei s'activi amb usuaris reals.
- [ ] Tasca 5/7: enviar d'una en una i validar el temps d'espera (les ràfegues superen els 10 s proposats).
- [ ] Tancar com arriba la imatge a producció (ara, còpia manual provisional).
- [ ] Validar el `start_period` de 180 s, el llindar d'avortament i `--oom-score-adj`.
- [ ] Tasca 5/7: client del backend. El xat continua amb `ApproveAllModerator`.

## US de Taiga

- TG-101
