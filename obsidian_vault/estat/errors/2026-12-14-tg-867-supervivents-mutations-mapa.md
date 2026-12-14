---
titol: "TG-867: Cobertura insuficient dels filtres del mapa"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-867"]
font: "Execució local inicial de Stryker i job de Stryker del run de CI #49330753252 (PR #321, 14/12/2026); review de raquelrubiosuarez"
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

Es van afegir proves per als estats de cerca i localització. El job final de Stryker del run `49330753252` va acabar amb un score de 75,95 %, per sobre del llindar del 70 %: 51 mutants supervivents i 1 sense cobertura. La incidència de cobertura queda corregida; el resultat ja no està en execució.

El commit `5d189bb05` (`test: cover map filter edge states`) es va crear després del commit `6e11f210e` (`feat: add map favorites and advanced filters`). Els tests funcionals inicials sí que precedeixen el `feat:`, però aquest bloc d'assertions addicionals es va afegir després de revisar Stryker; no s'ha reescrit l'historial.

## Test de regressió

`frontend/src/features/events/components/MapScreen.test.tsx`: els tests `TG-867 filters advanced-search results by Active and Upcoming`, `TG-867 hides previous search results while new filters load`, els tests dels estats de Near me i `TG-867 retries subscriptions and enables Favorites after they load`. La review de la PR #321 hi ha afegit proves per a la identitat estable dels marcadors, la selecció per id i l'anunci d'errors a iOS.

## Lliçó

Cap: els criteris ja exigien combinar els filtres i conservar els estats accessibles; faltaven assertions específiques als tests.
