---
titol: "La captura Playwright va coincidir amb la mutació temporal del bundle"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-948"]
font: "Playwright al navegador amb l'app Expo en Docker durant TG-948"
fase: prova-manual
capa: frontend-test
regressio: "Screenshot harness: wait until Stryker restores the source before building the app bundle"
commit:
llico: cap
etiquetes: [error-testing, frontend, tg-948, playwright]
---

# La captura Playwright va coincidir amb la mutació temporal del bundle

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `corregit`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Durant una captura, Metro va respondre 500 en carregar un recurs de l'app.

## Causa

La captura s'havia iniciat mentre Stryker substituïa temporalment els fitxers font per compilar mutants.

## Correcció

Aturar la captura, esperar que Stryker acabés i tornar a obrir l'app amb el codi restaurat.

## Test de regressió

Repetir Playwright a 413 × 921 després de completar Stryker, i comprovar els estats amb stories, visor i sense stories.

## Lliçó

No executar el servidor visual en paral·lel amb la fase de mutació que canvia fitxers font.
