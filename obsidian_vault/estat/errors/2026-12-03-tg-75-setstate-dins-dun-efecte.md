---
titol: "TG-75: els hooks de recordatoris actualitzaven estat dins d'efectes"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #210 (03/12/2026)"
fase: review
capa: frontend
regressio: "frontend/.eslintrc.js::plugin:react-hooks/recommended (pnpm lint)"
commit: "53f9b4ca"
llico: cap
etiquetes: [error-testing]
---

# TG-75: els hooks de recordatoris actualitzaven estat dins d'efectes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`useReminderEvent` sincronitzava el paràmetre de ruta i els esdeveniments carregats des d'un efecte que cridava `setState`, patró que no compleix les regles de React Hooks.

## Causa

L'estat derivat de la ruta i de les dades es calculava després del render dins de `useEffect`, en lloc de derivar-se durant el render. `useRef` no és una infracció: el hook actual el fa servir per recordar els identificadors ja tractats.

## Correcció

El canvi `53f9b4ca` va treure les actualitzacions d'estat dels efectes i en va derivar l'estat durant el render.

## Test de regressió

`pnpm lint` aplica `plugin:react-hooks/recommended` des de `frontend/.eslintrc.js` i detecta actualitzacions d'estat dins d'efectes.

## Lliçó

No cal una regla nova: el lint del frontend ja comprova aquest patró.
