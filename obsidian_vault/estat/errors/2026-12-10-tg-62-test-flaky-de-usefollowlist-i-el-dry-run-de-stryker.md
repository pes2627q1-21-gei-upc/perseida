---
titol: "TG-62: un test intermitent de useFollowList feia caure la prova en sec de Stryker"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Execució de Stryker de la PR #294 (10/12/2026)"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/follows/hooks/useFollowList.test.tsx (l'última pàgina)"
commit: "21b3972d5"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: un test intermitent de useFollowList feia caure la prova en sec de Stryker

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Stryker abortava a la prova en sec perquè el test de l'última pàgina fallava a vegades, mentre `pnpm jest` passava.

## Causa

El test demanava la pàgina següent sense esperar que l'anterior estigués carregada, i amb el runner de Stryker (més lent) hi havia una cursa.

## Correcció

El test espera cada pàgina abans de demanar-ne la següent.

## Test de regressió

frontend/src/features/follows/hooks/useFollowList.test.tsx (l'última pàgina)

## Lliçó

Un test que encadena pàgines o crides asíncrones espera cada pas amb `waitFor`. Un test intermitent es corregeix en el moment, perquè Stryker no pot arrencar amb una prova en sec en vermell. Vegeu [[2026-12-10-tg-62-espia-de-settimeout-sense-restaurar-trenca-stryker]].
