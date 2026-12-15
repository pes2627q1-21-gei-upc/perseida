---
titol: "TG-944: imports nous fora del format Prettier"
tipus: error-testing
estat: obert
data: "2026-12-15"
us: ["TG-944"]
font: "pnpm lint dins Docker durant la implementació de TG-944"
fase: roig-inesperat
capa: frontend
regressio: "pnpm lint -- eslint/prettier sobre frontend/src/features/outings/components/LocationMap.tsx i LocationMap.web.tsx"
commit:
llico: cap
etiquetes: [error-testing, frontend, lint, prettier]
---

# TG-944: imports nous fora del format Prettier

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm lint` va aturar la verificació amb dues infraccions de format als imports nous de `LocationMap.tsx` i `LocationMap.web.tsx`.

## Causa

Els imports afegits no seguien l'amplada i els salts de línia que aplica Prettier al repositori.

## Correcció

Es van ajustar els imports al format del projecte.

## Test de regressió

`pnpm lint` dins el contenidor Docker.

## Lliçó

Cap: cas puntual. Executar Prettier/lint després d'afegir imports.
