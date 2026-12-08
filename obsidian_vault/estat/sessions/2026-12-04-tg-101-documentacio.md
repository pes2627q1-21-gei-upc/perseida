---
titol: "Sessió 2026-12-04: documentació de la moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-101"]
font: "US TG-101 (#516); branca feature/TG-101-moderation-docs; .github/workflows/ci.yml i infra/docker-compose.yml; llicència comprovada a l'API i la fitxa de Hugging Face (04/12/2026); rebase de la pila i criteri 11 comunicats per la persona responsable (04/12/2026)"
etiquetes: [sessio, moderacio, documentacio]
---

# Sessió 2026-12-04 · Documentació de la moderació

## Objectiu

Documentar [[moderation]] (tasca 7 de 7 de TG-101). Continua [[2026-12-04-tg-101-avaluacio-text]].

## Què s'ha fet

- README d'`infra/` (en, ca, es): les referències a Kev-4B s'han substituït per l'estat real del servei.
- README de l'arrel (en, ca, es): el servei i el client del backend existeixen, sense ús i fora de producció.
- Llicència de Falconsai comprovada (no és una revisió legal) i anotada al README del servei, a [[moderation]] i a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. `MODELS_NOTICE.txt` no la contradiu i no s'ha tocat.
- Criteri 9 contrastat amb els jobs `moderation` i `moderation-image` de `ci.yml`.
- La pila s'havia rebasat sobre `develop`, resolent un conflicte a `cataleg-codis.md` conservant les seccions de TG-97 i TG-101.
- Només documentació: cap canvi de codi ni de CI.

## Decisions preses

Cap ADR nova; es manté [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. La persona responsable dona per bo el criteri 11 amb la revisió del conjunt feta per una sola persona.

## Canvis al vault

- [[moderation]]
- [[visio-general]]: estat de la moderació al diagrama i a la taula.
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]: nota afegida, sense reescriure el text anterior.

## Pendent / següents passos

- [ ] Review i fusió de la tasca 7/7.
- [ ] TG-81: connectar el client del backend.
- [ ] Abans de publicar la imatge: decidir-ho i revisar les llicències (vegeu [[moderation#Llicències]]).

## US de Taiga

- TG-101
