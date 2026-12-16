---
titol: "TG-666: a la web, l'estrella no deia si l'esdeveniment estava seguit"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-666"]
font: "Review d'AlexGa03 a la PR #218 (02/12/2026), troballa ALTA"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/SubscriptionStar.test.tsx::says pressed=%s on the web too"
commit: "a22b2ff8"
llico: cap
etiquetes: [error-testing, esdeveniments, accessibilitat, web]
---

# TG-666: a la web, l'estrella no deia si l'esdeveniment estava seguit

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la web, el `<button>` de l'estrella sortia sense `aria-pressed`: un lector de pantalla llegia «Segueix X» tant si l'esdeveniment estava seguit com si no (WCAG 4.1.2). Ja passava a la fila de l'Agenda, i amb la PR arribava també a la fitxa.

## Causa

`SubscriptionStar` només donava l'estat amb `accessibilityState.selected`. A `react-native-web` 0.21, `createDOMProps` no llegeix `accessibilityState`, només les props `aria-*` o `accessibility*` soltes. A més, per a un botó que s'activa i es desactiva, l'estat que toca és «premut», no «seleccionat».

## Correcció

Commit `a22b2ff8`: `aria-pressed={subscribed}` per a la web, mantenint `accessibilityState` per a Android i iOS. Ho explica [[frontend]].

## Test de regressió

`frontend/src/features/events/components/SubscriptionStar.test.tsx`: `says pressed=%s on the web too`, amb `true` i `false`.

## Lliçó

Cap de moment. Si es repeteix (un estat d'accessibilitat que només es dona amb `accessibilityState`), caldrà afegir a la guia d'accessibilitat de `frontend-component` que, a la web, l'estat va amb `aria-*`.
