---
titol: "TG-924 · Jest al contenidor no trobava expo-modules-core amb dependències parcials"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-924"]
font: "Primera execució de `PostItem.test.tsx` en Docker després d'interrompre una instal·lació sobre un node_modules muntat"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/posts/components/PostItem.test.tsx::TG-924 keeps a very elongated portrait photo proportional, contained, and bounded in the feed card"
commit: "6b2bcfee (test)"
llico: cap
etiquetes: [error-testing, frontend, docker, jest]
---

# Jest al contenidor no trobava expo-modules-core amb dependències parcials

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera execució en Docker de `PostItem.test.tsx` va acabar abans de recollir tests: Jest no podia resoldre `expo-modules-core` des dels enllaços PNPM del muntatge.

## Causa

El contenidor havia començat una instal·lació sobre un `node_modules` muntat des de Windows i el procés es va interrompre abans de completar el magatzem virtual. La suite no s'havia executat; no era una fallada del codi ni del test.

## Correcció

La dependència es va instal·lar amb `pnpm install --frozen-lockfile` en un volum `node_modules` separat dins del contenidor. La suite `PostItem.test.tsx` va passar (29 tests).

## Test de regressió

La mateixa suite executada en un contenidor amb el seu volum de dependències complet: 1 suite, 29 tests aprovats.

## Lliçó

`cap`: és una fallada puntual de preparació de l'entorn; les dependències de Docker es van aïllar del `node_modules` del host i la suite va passar sense canvis al codi.
