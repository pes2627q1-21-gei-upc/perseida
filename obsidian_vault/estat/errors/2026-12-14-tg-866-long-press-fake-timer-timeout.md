---
titol: "TG-866: el test del gest en prémer quedava encallat amb temporitzadors falsos"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Prova local dels tests de EventSheet durant el cicle TDD (2026-12-14)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.test.tsx: at night lights up the close button while it is held; keeps visible pressed feedback on the filled action buttons"
commit: "424d875a"
llico: cap
etiquetes: [error-testing, frontend, testing, esdeveniments]
---

# TG-866: el test del gest en prémer quedava encallat amb temporitzadors falsos

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En substituir l'espera real de 150 ms d'un `longPress` per temporitzadors falsos, una primera versió del test no resolia la interacció i arribava al timeout de 30 s. Un intent amb `fireEvent(..., 'pressIn')` deixava l'estil visual sense el feedback premut.

## Causa

`userEvent.longPress` espera que el rellotge avanci durant la durada del gest. Un callback `advanceTimers` buit manté pendent la seva promesa; `fireEvent` invoca el callback del control, però no simula l'estat intern de Pressability que calcula `pressed`.

## Correcció

El test usa `userEvent.longPress` amb `jest.useFakeTimers()`: l'avenç controlat arriba al punt de comprovació de 150 ms i una promesa de sincronització indica que el control ja està premut; després el test avança la resta dels 250 ms. `afterEach` restaura els temporitzadors reals.

## Test de regressió

Els dos tests de `EventSheet.test.tsx` comproven l'estil durant la premuda i després de deixar anar el control. Les dues suites de EventSheet passen amb 92 tests.

## Lliçó

Cas aïllat de proves d'interacció; per comprovar l'estat `pressed` de `Pressable`, cal el gest de `userEvent` i controlar el seu rellotge, no cridar directament `pressIn` ni esperar temps real.
