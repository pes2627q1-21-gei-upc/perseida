---
titol: "Sessió 2026-12-02: contracte del servei de moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-101"]
font: "US TG-101 (#510); branca feature/TG-101-moderation-contracte; informe de l'spike de moderació (§0 i §14)"
etiquetes: [sessio, moderacio]
---

# Sessió 2026-12-02 · Contracte del servei de moderació

## Objectiu

Fixar el contracte HTTP de `moderation` (tasca 1 de 7 de TG-101) i documentar la decisió que substitueix ADR-0007.

## Què s'ha fet

- Contracte amb TDD a `infra/moderation/`: tests en vermell (`b718b1f2`, `37305858`), documentació (`04d06858`), implementació amb classificadors injectables (`e0894f89`), CI (`f380531c`) i tests de la revisió (`1f4abb69`).
- Correccions de la revisió, encara sense commit en escriure aquesta nota (la persona les commiteja com a `fix`): límit de 16384 bytes al cos de text (`TEXT_TOO_LARGE`), `NOT_FOUND` i `METHOD_NOT_ALLOWED` en `problem+json`, cos no interpretable com a 422, sortida del model de tipus erroni com a 500 i final del procés amb qualsevol `BaseException` a la càrrega. Contracte actualitzat a [[moderation]].
- **113 tests en verd en local.** Encara no hi ha cap execució de la CI a GitHub.
- CI: job `moderation` a `.github/workflows/ci.yml`, amb la cobertura enviada a `sonar`. Vegeu [[qualitat]].
- Documentació al vault i als `README` de l'arrel.
- Revisió de la documentació, corregida: `README` d'arrel encara amb Kev-4B; a l'ADR, política i caràcter provisional de les xifres de text i composició del conjunt d'imatges; models marcats com a previstos als diagrames; CI de moderació documentada.
- No hi ha models, Dockerfile, compose ni client al backend; el xat continua amb `ApproveAllModerator`.

## Decisions preses

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], que substitueix [[0007-moderacio-local-kev-4b-sincrona]].
- Contracte aprovat a la tasca 1 de 7: vegeu [[moderation]].

## Canvis al vault

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], [[0007-moderacio-local-kev-4b-sincrona]], [[00-index]]
- [[moderation]], [[api]], [[chat]], [[visio-general]], [[arquitectura-fisica]], [[backend-hexagonal]]
- [[testing]], [[qualitat]], [[stakeholders]] i els `README` del vault

## Pendent / següents passos

- [ ] Commitejar les correccions de la revisió i executar la CI a GitHub.
- [x] Una fallada de `moderation` bloqueja la fusió: `sonar` falla en lloc d'ometre's, sense canviar el ruleset (03/12/2026, review de la PR #225).
- [ ] Tasca 2/7: convertir a `float` la puntuació de numpy abans de retornar-la; el servei només accepta `int` o `float` (un `numpy.float32` donaria 500).
- [ ] Resta de tasques de TG-101: models, imatge, compose i client del backend.
- [x] ADR-0041 acceptada a la PR (03/12/2026), alineada amb els criteris de TG-81 després de la segona review: asíncrona, i res es difon sense avaluar.
- [ ] Validar la qualitat (conjunt revisat, TG-104; fotos reals) i el límit de memòria amb Docker.
- [ ] Verificar la llicència de Falconsai i el temps d'espera de 10 s.
- [ ] Adaptar el flux del xat d'[[0033-xat-per-esdeveniment-sala-missatge-i-flux]] i del directe a la moderació asíncrona, i definir la revisió humana (TG-81).
- [ ] Definir el procés de revisió humana (TG-81).

## US de Taiga

- TG-101
