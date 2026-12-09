---
titol: "pnpm executat en un worktree d'usar i llençar va treure @babel/runtime del node_modules del repo principal"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-81"]
font: "TG-81 (#713); branca feature/TG-81-moderation-frontend, reproducció del vermell del cicle 3 (51d5d380)"
fase: prova-manual
capa: frontend
regressio: "No aplica: error d'entorn, no del codi."
commit: "e0097a58"
llico: cap
etiquetes: [error-testing, moderacio, entorn, pnpm, worktree]
---

# `pnpm` executat en un worktree d'usar i llençar va treure `@babel/runtime` del `node_modules` del repo principal

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En reproduir al worktree principal el vermell del cicle 3 de la tasca 7/8, les 4 suites van fallar per `Cannot find module '@babel/runtime/helpers/interopRequireDefault'` i no per l'aserció esperada. Un vermell així no demostra res: no diu si els tests fallen pel motiu correcte.

## Causa

El vermell s'havia preparat en un worktree d'usar i llençar amb el `node_modules` del repo principal enllaçat. Una ordre `pnpm` executada dins aquell worktree va reescriure el `node_modules` compartit i en va treure `@babel/runtime`. El codi i els tests no hi tenien res a veure.

## Correcció

`pnpm install --frozen-lockfile` al worktree principal, que va restaurar les dependències sense cap canvi a `package.json` ni al lockfile.

## Test de regressió

No aplica: és un error d'entorn. Es comprova a mà que el worktree principal encara té les dependències abans de reproduir un vermell.

## Lliçó

Cap canvi de skill. En un worktree d'usar i llençar no s'enllaça el `node_modules` del principal o, si s'enllaça, no s'hi executa `pnpm`: s'usen `npx jest` i `npx tsc`. Després de cada encàrrec amb worktree, cal comprovar que el principal encara té les dependències abans de reproduir un vermell.
