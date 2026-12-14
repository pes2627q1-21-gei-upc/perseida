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
- El commit `test(TG-867): cover map filter edge states` falla abans de la implementació per l'absència dels filtres; després, les proves passen amb el commit `feat(TG-867): add map favorites and advanced filters`.
- La suite d'esdeveniments passa: 55 suites i 756 tests. `pnpm typecheck` i ESLint sobre els fitxers canviats també passen.
- S'ha actualitzat i pujat la branca `feature/TG-867-favorits-mapa`; la PR #321 continua apilada sobre la PR #320.
- La CI més recent ha passat l'export web, E2E admin i tests frontend; Stryker encara està en execució.
- Un run de CI anterior va fallar en un test de TG-97 fora del diff; no es va reproduir localment i la suite completa del run següent ha passat. S'ha registrat a [[2026-12-14-tg-97-fallada-intermitent-minigame-ci]].

## Decisions preses

- No s'ha canviat l'arquitectura ni s'ha pres cap decisió nova; es mantenen els hooks, components i tokens existents.

## Canvis al vault

- [[2026-12-14-tg-867-supervivents-mutations-mapa]]
- [[2026-12-14-tg-97-fallada-intermitent-minigame-ci]]

## Pendent / següents passos

- [ ] Revisar el resultat final de Stryker; actualitzar la PR #321 i tancar [[2026-12-14-tg-867-supervivents-mutations-mapa]] quan els supervivents estiguin classificats.
- [ ] Netejar els artefactes locals de Stryker després de tancar-ne la revisió.

## US de Taiga

- TG-867
