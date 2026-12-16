---
titol: "TG-940 · Review: mutation testing dels comentaris"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-940"]
font: "Review de la PR 338 (CHANGES_REQUESTED) i job `frontend` de la CI"
etiquetes: [sessio, frontend, testing, mutation, review]
---

# Sessió 2026-12-15 · TG-940 Review: mutation testing dels comentaris

## Objectiu

Atendre la review de la PR 338 (comentaris de les publicacions: tancar amb gest, acció accessible i Escape). El job `frontend` fallava al mutation testing (Stryker): puntuació 67,92 % amb llindar 70 % ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]). El job `sonar` fallava només perquè depèn del `frontend`.

## Què s'ha fet

- Verificat el comentari contra el codi: els mutants supervivents eren reals i tots a tests que faltaven, no a codi de producció.
- `useSwipeToDismiss.test.ts` (nou): fronteres del gest (claim a 8 px, tancament a 120 px), arrossegament diagonal i horitzontal en els dos sentits, llista a dalt (offset 0 i rebot negatiu) i a un píxel del cim, i `onDismiss` canviant entre renders.
- `FeedModalShell.adaptive.test.tsx`: `fade`/`slide`/`none`, `onRequestClose`, acció `escape` (etiqueta i ignorar altres accions), capçalera enfocable, fons fora de l'arbre d'accessibilitat, estils de la fulla estreta i de la targeta ampla, títol centrat només a l'adaptatiu i espaiador només a la targeta ampla.
- Cap canvi al codi de producció.

## Resultat

| Fitxer | Abans | Ara |
|---|---|---|
| `FeedModalShell.tsx` | 51,92 % | 100 % |
| `useSwipeToDismiss.ts` | 81,25 % | 96,88 % |
| `PostCommentsModal.tsx` | 86,36 % | 86,36 % |
| Total del diff (`pnpm test:mutation`) | 67,92 % | 96,23 % |

`tsc`, `eslint` i els tests de `posts` en verd. La CI completa encara no s'ha tornat a executar.

## Decisions preses

- Es maten els supervivents de `FeedModalShell` amb tests d'estil (`StyleSheet.flatten`) i no s'afegeixen més `Stryker disable`.
- No es toquen els 3 supervivents de `PostCommentsModal`: la puntuació ja supera el llindar.

## Canvis al vault

- Aquesta nota de sessió.

## Pendent / següents passos

- Commit `test:` amb els dos fitxers de test (el fa la persona) i push perquè la CI torni a córrer.
- Respondre la review i demanar una nova aprovació.

## US de Taiga

- TG-940
