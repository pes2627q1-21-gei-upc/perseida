---
titol: "TG-62: un anell sense geometria amagat per un Stryker disable"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Revisió de la PR #291 (10/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/follows/components/FollowButton.test.tsx (anell visible)"
commit: "560dcd25c i 0eff086eb; abans 1abfac421"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: un anell sense geometria amagat per un Stryker disable

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

L'anell del satèl·lit del botó «Segueix» no tenia mida i no es veia, i els tests i Stryker no ho detectaven.

## Causa

La geometria i els estils decoratius s'havien exclòs de Stryker amb comentaris `Stryker disable`, i cap test comprovava que l'anell tingués mida: el desactivat amagava el bug.

## Correcció

Un test en vermell d'anell visible (`560dcd25c`) i l'anell amb mida i fade del satèl·lit (`0eff086eb`).

## Test de regressió

frontend/src/features/follows/components/FollowButton.test.tsx (anell visible)

## Lliçó

No es desactiva Stryker sobre el que fa visible un element: es prova la mida o es mesura. Un `Stryker disable` s'ha de justificar i no pot cobrir comportament visible. Vegeu [[2026-12-10-tg-62-stryker-69-per-cent-a-follow-button]].
