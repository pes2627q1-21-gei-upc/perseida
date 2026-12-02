---
titol: "TG-671: Stryker al 56,79 % a la CI per estils reindentats sense cap test"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-671"]
font: "CI de la PR #211 (run 46878640090)"
fase: ci-mutants
capa: frontend
regressio: "`EventRow.test.tsx` › «EventRow layout (TG-671)»; `EventsScreen.test.tsx` › «Events tab: layout with the summary (TG-671)»"
commit: "8619cd96"
llico: convencio
etiquetes: [error-testing]
---

# TG-671: Stryker al 56,79 % a la CI per estils reindentats sense cap test

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El job `frontend` de la PR #211 va fallar a Stryker: puntuació de 56,79 % (llindar del 70 %), amb 35 de 81 mutants vius. A `EventRow.tsx` en sobrevivien 21 i a `EventsScreen.tsx`, 14.

## Causa

Stryker muta totes les línies afegides o canviades de la PR, també les que només es mouen o es reindenten. A `EventRow` es va treure el bloc de l'estrella d'un `if`, i a `EventsScreen` el `FlatList` es va posar dins d'un `View`. Aquestes línies (estils com `alignItems`, `gap`, `flex`, el pes de la icona, el color de l'error, `showsVerticalScrollIndicator`) no les comprovava cap test, perquè ja hi eren abans i abans no es mutaven. Hi havia també un `useCallback` amb un mutant equivalent i el helper `listIsBusy`, que acceptava `accessibilityState.busy` **o** `aria-busy` i per això no detectava si en faltava un.

En local no es va veure: la prova inicial de Stryker va fer timeout mentre corrien altres suites, i només es va comptar el nombre de mutants (81).

## Correcció

Tests de disseny de la fila i de la pantalla (amplada dels detalls, estrella centrada, plena o buida, color de l'error, columna o fila, marge pel tab bar, scroll sense indicador), `listIsBusy` exigeix tots dos atributs i `closeSheet` va sense `useCallback`.

## Test de regressió

Els dos blocs de la capçalera. La CI de la PR torna a passar Stryker.

## Lliçó

Comptar els mutants no n'hi ha prou. Si una PR **mou o reindenta** un bloc de JSX, Stryker en mutarà tots els estils: o els tests els comproven, o el diff no els ha de tocar. Abans de demanar la PR, deixa acabar `pnpm test:mutation` en local sense altres suites en marxa i mira la puntuació, no només el recompte.
