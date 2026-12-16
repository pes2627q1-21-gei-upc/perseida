---
titol: "TG-62: els toasts quedaven amagats darrere del Modal natiu"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Revisió de la PR #292 (10/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/follows/components/UserQuickCard.test.tsx (toast dins el modal)"
commit: "b5940280e"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: els toasts quedaven amagats darrere del Modal natiu

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un error a la targeta ràpida (que és un `Modal`) mostrava el toast per darrere i la persona no el veia.

## Causa

El `ToastHost` viu a l'arrel de l'app, i un `Modal` natiu es pinta per sobre de tot l'arbre.

## Correcció

El `ToastHost` pot anar a sobre del seu pare, i la targeta en munta un dins el `Modal`. A Android el toast no es pot descartar tocant-lo i s'esvaeix als 4 s (limitació assumida a l'ADR).

## Test de regressió

frontend/src/features/follows/components/UserQuickCard.test.tsx (toast dins el modal)

## Lliçó

Tot el que ha de ser visible sobre un `Modal` s'ha de muntar dins d'ell. Vegeu [[2026-12-02-tg-671-modal-no-visible-fora-de-l-arbre]] i [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]].
