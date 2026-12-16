---
titol: "TG-944: Jest no trobava jest-expo al contenidor temporal"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "Cicle TDD local dins Docker per a TG-944"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/LocationField.test.tsx (suite Jest després d'instal·lar dependències al volum Docker persistent)"
commit:
llico: cap
etiquetes: [error-testing, frontend, docker, jest]
---

# TG-944: Jest no trobava jest-expo al contenidor temporal

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El typecheck va passar, però Jest es va aturar durant la configuració amb `Preset jest-expo not found relative to rootDir /repo/frontend`.

## Causa

La instal·lació de dependències i la suite no compartien un directori `node_modules` persistent dins del contenidor Docker.

## Correcció

Es va canviar l'execució perquè instal·lació i Jest facin servir el mateix volum Docker persistent per a `frontend/node_modules`.

## Test de regressió

`frontend/src/features/outings/components/LocationField.test.tsx`, després de reinstal·lar al volum persistent.

## Lliçó

Cap: cas puntual del muntatge de Docker. En executar Jest dins d'un contenidor efímer, comparteix un volum `node_modules` persistent entre instal·lació, typecheck i tests.
