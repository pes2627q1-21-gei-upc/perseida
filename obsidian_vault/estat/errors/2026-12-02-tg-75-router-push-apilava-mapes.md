---
titol: "TG-75: tocar un recordatori amb `router.push` apilava un mapa nou cada cop"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/notifications/hooks/useReminderNavigation.test.tsx"
commit: "e98a4b0a"
llico: cap
etiquetes: [error-testing]
---

# TG-75: tocar un recordatori amb `router.push` apilava un mapa nou cada cop

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Cada recordatori tocat amb el mapa ja obert afegia una pantalla de mapa a la pila, de manera que «enrere» passava per mapes repetits.

## Causa

La navegació usava `router.push('/map?eventId=…')`, que sempre apila, en lloc de reutilitzar la ruta existent.

## Correcció

`router.navigate` reutilitza el mapa (`e98a4b0a`, amb el `test:` `eaf40c2e` abans).

## Test de regressió

`useReminderNavigation.test.tsx` comprova que un recordatori navega amb `navigate`, no amb `push`.

## Lliçó

Cap de nova: en navegar a una ruta que pot ser ja oberta, s'usa `navigate` i la prova n'assegura el mètode.
