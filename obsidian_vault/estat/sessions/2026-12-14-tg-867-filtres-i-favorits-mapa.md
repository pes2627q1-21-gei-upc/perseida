---
titol: "Sessió TG-867: filtres i favorits al mapa"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-867"]
font: "PR #320 i PR #321; verificació local"
etiquetes: [sessio, tg-867]
---

# Sessió 2026-12-14 · TG-867 filtres i favorits al mapa

## Objectiu

Continuar la implementació aprovada de TG-867 al worktree existent i completar la verificació de la pila de PR.

## Què s'ha fet

- S'han revisat els supervivents i els mutants sense cobertura de la primera execució de Stryker. El resultat inicial era 70,11 % (122 morts, 45 supervivents i 7 sense cobertura).
- S'han afegit proves test-first per a filtres Actius/Futurs sobre resultats de cerca, cerca pendent sense resultats antics, Near me i els seus estats accessibles, reintent de subscripcions i transicions entre marcadors.
- Els tests funcionals inicials precedeixen el commit `feat(TG-867): add map favorites and advanced filters`. El commit `test(TG-867): cover map filter edge states` (`5d189bb05`, 16:16) es va afegir després del `feat:` (15:54), per cobrir supervivents de Stryker; l'historial no s'ha reescrit.
- La suite d'esdeveniments passa: 55 suites i 756 tests. `pnpm typecheck` i ESLint sobre els fitxers canviats també passen.
- S'ha actualitzat i pujat la branca `feature/TG-867-favorits-mapa`; la PR #321 continua apilada sobre la PR #320.
- El run de CI #49330753252 va acabar amb Stryker a 75,95 % (llindar 70 %), amb 51 supervivents i 1 mutant sense cobertura.
- Un run de CI anterior va fallar en un test de TG-97 fora del diff; no es va reproduir localment i la suite completa del run següent ha passat. S'ha registrat a [[2026-12-14-tg-97-fallada-intermitent-minigame-ci]].
- La review de la pila ha afegit proves de regressió per la identitat dels marcadors, la selecció per id, el scroll dels filtres i l'anunci d'errors a iOS; el seguiment és a [[2026-12-14-tg-867-recebre-review]].

## Decisions preses

- No s'ha canviat l'arquitectura ni s'ha pres cap decisió nova; es mantenen els hooks, components i tokens existents.

## Canvis al vault

- [[2026-12-14-tg-867-supervivents-mutations-mapa]]
- [[2026-12-14-tg-97-fallada-intermitent-minigame-ci]]

## Pendent / següents passos

- Stryker queda documentat al 75,95 %; no hi ha cap anàlisi de mutants en curs d'aquesta sessió.

## US de Taiga

- TG-867
