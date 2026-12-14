---
titol: "TG-867: Cobertura insuficient dels filtres del mapa"
tipus: error-testing
estat: obert
data: "2026-12-14"
us: ["TG-867"]
font: "Execució local de Stryker abans dels tests addicionals de la PR #321"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.test.tsx"
commit: "5d189bb05"
llico: cap
etiquetes: [error-testing, tg-867, frontend]
---

# TG-867: Cobertura insuficient dels filtres del mapa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera execució de Stryker va donar 70,11 % (122 mutants morts, 45 supervivents i 7 sense cobertura). El llindar passava, però hi havia branques de cerca avançada i estats de localització sense comprovacions específiques.

## Causa

Els tests inicials verificaven la combinació de filtres, però no els filtres Actius/Futurs sobre resultats de cerca, la desaparició dels resultats anteriors durant una cerca pendent, ni els estats de localització i reintent de subscripcions.

## Correcció

Es van afegir tests de regressió en un commit `test:` anterior al commit `feat:`. Inclouen aquests casos i el canvi de selecció entre marcadors d'esdeveniment i sortida. L'execució actual de Stryker a CI encara ha de confirmar la classificació dels mutants restants.

## Test de regressió

`frontend/src/features/events/components/MapScreen.test.tsx`: els tests `TG-867 filters advanced-search results by Active and Upcoming`, `TG-867 hides previous search results while new filters load`, els tests dels estats de Near me i `TG-867 retries subscriptions and enables Favorites after they load`.

## Lliçó

Cap: els criteris ja exigien combinar els filtres i conservar els estats accessibles; faltaven assertions específiques als tests.
