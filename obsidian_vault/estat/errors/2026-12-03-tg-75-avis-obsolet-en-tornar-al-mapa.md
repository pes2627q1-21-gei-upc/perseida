---
titol: "TG-75: un avís «no disponible» obsolet reapareixia en tornar al mapa"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #209 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::drops the unavailable notice when the map loses focus, so it is not stale on return"
commit: "57f215fa"
llico: skill
etiquetes: [error-testing]
---

# TG-75: un avís «no disponible» obsolet reapareixia en tornar al mapa

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'un recordatori no disponible, en sortir del mapa i tornar-hi es veia l'avís antic, tot i que ja no corresponia a cap toc recent.

## Causa

L'estat `unavailable` de `useReminderEvent` sobrevivia mentre el mapa quedava muntat però sense focus a la pila de navegació.

## Correcció

El hook llegeix `useIsFocused()` i, si el mapa perd el focus amb l'estat `unavailable`, el passa a `dismissed` (`57f215fa`, amb el `test:` `dd332e12` abans).

## Test de regressió

`MapScreen.reminder.test.tsx`: «drops the unavailable notice when the map loses focus, so it is not stale on return».

## Lliçó

La skill `.agents/skills/frontend-pagina/SKILL.md` ara indica que l'estat lligat a un paràmetre es reinicia quan canvia l'identificador o la pantalla perd el focus.
