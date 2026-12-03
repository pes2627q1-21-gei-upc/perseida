---
titol: "TG-75: un avís «no disponible» antic tornava a sortir sota la fitxa d'un recordatori posterior"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #209 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::does not bring back an old unavailable notice when a later reminder opens from the cache"
commit: "02d5fa95"
llico: skill
etiquetes: [error-testing]
---

# TG-75: un avís «no disponible» antic tornava a sortir sota la fitxa d'un recordatori posterior

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'un recordatori no disponible, un recordatori posterior que s'obria des de la cache feia reaparèixer l'avís antic sota la fitxa nova.

## Causa

L'estat del primer recordatori (`unavailable`) sobrevivia en canviar el paràmetre `eventId`.

## Correcció

En canviar el paràmetre, l'estat es reinicia mentre es renderitza (no en un efecte): un recordatori nou substitueix l'avís antic (`02d5fa95`, amb el `test:` `0be53f46` abans).

## Test de regressió

`MapScreen.reminder.test.tsx`: «does not bring back an old unavailable notice when a later reminder opens from the cache».

## Lliçó

La skill `.agents/skills/frontend-pagina/SKILL.md` ara indica que l'estat lligat a un paràmetre es reinicia quan canvia l'identificador o la pantalla perd el focus.
