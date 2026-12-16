---
titol: "TG-55: pnpm no verificava la signatura del runner de Jest sense xarxa"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-55"]
font: "Execució local dels tests frontend de TG-55"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/details/EventDetailsScreen.test.tsx"
commit: "cap (incidència de l'entorn de verificació)"
llico: cap
etiquetes: [error-testing, jest, eines]
---

# TG-55: pnpm no verificava la signatura del runner de Jest sense xarxa

> [!info] Fases
> `roig-inesperat` · corregit. Lliçó: cap canvi de codi ni de configuració del projecte; vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm.cmd test` no arrencava: el wrapper fixat intentava consultar el registre per verificar la signatura de `pnpm@12.15.0`, però l'entorn no tenia accés a la xarxa. El Jest del checkout tampoc resolia `@babel/runtime` des de les dependències locals.

## Causa

La instal·lació de dependències del checkout no tenia un arbre complet que permetés executar Jest directament i la verificació del wrapper de pnpm depenia d'una descàrrega no disponible. No era una fallada del codi ni del test.

## Correcció

S'ha executat Jest directament amb les dependències que ja existien al worktree de #223, afegint els seus `node_modules` i el paquet Babel Runtime a `modulePaths`. No s'ha canviat cap configuració ni cap dependència del projecte.

## Test de regressió

Amb aquest runner s'han executat les suites dirigides de `EventDetailsScreen` i `instrumentSpecs`: 54 tests passats.

## Lliçó

Quan falla l'arrencada de l'eina abans de carregar els tests, separar el problema del runner del resultat dels tests i reutilitzar només dependències ja instal·lades; no relaxar les assertions ni alterar la configuració del projecte.
