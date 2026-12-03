---
titol: "TG-669: Stryker donava un mutation score del 67,57 % perquè els tests no comprovaven estils ni textos exactes"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-669"]
font: "CI de la PR #192 (Stryker del frontend), 01/12/2026; sessió [[2026-12-01-tg-669-tg-668-perfil-public-i-xat-de-sortida]]"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/profile/__tests__/UserName.test.tsx, frontend/src/features/outings/components/OutingList.style.test.tsx, frontend/src/features/chat/components/MessageBubble.author.test.tsx i frontend/src/features/posts/components/PostItem.author.test.tsx"
commit: "7fba1d18, eb9ea4c8"
llico: cap
etiquetes: [error-testing]
---

# TG-669: Stryker donava un mutation score del 67,57 % perquè els tests no comprovaven estils ni textos exactes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La CI de la PR #192 (Stryker del frontend) va donar un mutation score del 67,57 %, per sota del llindar ([[0028-tdd-estricte-i-politica-de-testing-avancada]]). Sobrevivien mutants de literals d'estil i de text a `UserName`, `OutingList`, `MessageBubble` i `PostItem`.

## Causa

Els tests comprovaven que el component es veia i que el camí funcionava, però no els **valors exactes**: la mida de la zona tàctil, els estils i els textos. Un mutant que canviava un literal no feia fallar cap test. En local només s'havien passat els tests de Jest, no Stryker, de manera que el problema només va aparèixer a la CI.

## Correcció

- Assertions amb valors exactes (p. ex. la zona tàctil del nom és exactament el mínim tàctil) i proves d'estil i d'autor als components tocats.
- Els mutants equivalents o purament visuals es marquen amb `Stryker disable` i la raó, i el comentari cau a la línia del mutant.

## Test de regressió

Els tests de l'apartat `regressio` (a la capçalera): comproven valors exactes, de manera que els mutants de literal ja no sobreviuen.

## Lliçó

Escriure assertions de valors exactes (estils, mides i textos) en lloc de comprovar només la presència, i **mesurar Stryker en local abans d'obrir la PR**, només sobre els fitxers tocats. No s'ha ampliat cap skill ni convenció encara (`llico: cap`); si es repeteix, passa a convenció a [[testing]] segons [[retroalimentacio-de-testing]].
