---
titol: "TG-905: un test feia servir Text sense importar-lo"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-905"]
font: "Sessió TG-905"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/ui/QuietButton.test.tsx"
commit:
llico: cap
etiquetes: [error-testing, frontend]
---

# Un test feia servir `Text` sense importar-lo

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En passar al verd, el test nou de `QuietButton` continuava fallant. En el mateix run, cinc suites més no van arrencar; en repetir-lo van passar (causa no investigada).

## Causa

Faltava importar `Text` de `react-native`: es resolia al `Text` del DOM. El test en vermell fallava també per això, no només perquè faltava `iconOnly`.

## Correcció

Import afegit.

## Test de regressió

`QuietButton.test.tsx`; `tsc --noEmit` i `eslint` ho detecten.

## Lliçó

Cap: passar `tsc` abans del commit `test:` ja ho evita.
