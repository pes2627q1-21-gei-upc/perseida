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

- Tests del contracte en vermell a `infra/moderation/` (commits `b718b1f2` i `37305858`).
- Implementació del contracte (amb classificadors injectables, sense models) al directori de treball, encara sense commit en escriure aquesta nota.
- CI: job `moderation` a `.github/workflows/ci.yml`, cobertura enviada a `sonar` i `infra/moderation` afegit a `sonar-project.properties` (sense commit). Vegeu [[qualitat]].
- `infra/moderation/README.md` (sense commit).
- Documentació al vault i als `README` de l'arrel.
- Revisió de la documentació, corregida: `README` d'arrel encara amb Kev-4B; a l'ADR, política i caràcter provisional de les xifres de text i composició del conjunt d'imatges; models marcats com a previstos als diagrames; CI de moderació documentada.
- No hi ha models, Dockerfile, compose ni client al backend; el xat continua amb `ApproveAllModerator`.

## Decisions preses

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] (proposada), que substitueix [[0007-moderacio-local-kev-4b-sincrona]].
- Contracte aprovat a la tasca 1 de 7: vegeu [[moderation]].

## Canvis al vault

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], [[0007-moderacio-local-kev-4b-sincrona]], [[00-index]]
- [[moderation]], [[api]], [[chat]], [[visio-general]], [[arquitectura-fisica]], [[backend-hexagonal]]
- [[testing]], [[qualitat]], [[stakeholders]] i els `README` del vault

## Pendent / següents passos

- [ ] Fer commit de la implementació del contracte i de la CI; no consta cap execució de la CI a GitHub.
- [ ] Afegir `moderation` als checks requerits del ruleset de `develop`.
- [ ] Resta de tasques de TG-101: models, imatge, compose i client del backend.
- [ ] Acceptar ADR-0041 a la PR.
- [ ] Validar la qualitat (conjunt revisat, TG-104; fotos reals) i el límit de memòria amb Docker.
- [ ] Verificar la llicència de Falconsai i el temps d'espera de 10 s.
- [ ] Decidir la integració asíncrona al xat i el procés de revisió humana (TG-81).

## US de Taiga

- TG-101
