---
titol: "TG-75: una fitxa oberta tapava l'error del recordatori d'un altre esdeveniment"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #209 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::closes an existing event sheet when a refreshed reminder target is unavailable"
commit: "8aca0ce6"
llico: cap
etiquetes: [error-testing]
---

# TG-75: una fitxa oberta tapava l'error del recordatori d'un altre esdeveniment

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb la fitxa de l'esdeveniment A oberta, tocar el recordatori de B (no disponible) deixava la fitxa d'A a la vista i l'avís de B quedava amagat al darrere.

## Causa

El recordatori no tancava la fitxa que ja era oberta, així que l'estat del recordatori de B no es veia.

## Correcció

`useReminderEvent` rep `onUnavailable` (`closeSheet` a `map.tsx`) i el crida en començar la cerca i quan el resultat és no disponible, de manera que es tanca la fitxa oberta (`8aca0ce6`, amb el `test:` `bf8b88bd` abans).

## Test de regressió

`MapScreen.reminder.test.tsx`: «closes an existing event sheet when a refreshed reminder target is unavailable».

## Lliçó

Cap de nova: un estat d'una navegació externa no pot quedar sota una fitxa oberta per una altra acció.
