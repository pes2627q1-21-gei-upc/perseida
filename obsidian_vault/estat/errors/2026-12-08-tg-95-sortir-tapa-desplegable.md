---
titol: "TG-95: a 360 px el botó de sortir tapava el desplegable d'idioma"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-95"]
font: "Comprovació del criteri 9 a la web demanada a la review de la PR #256 (08/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/language/components/LanguageMenu.test.tsx (en inline, el menú té zIndex positiu)"
commit: "735fac38"
llico: cap
etiquetes: [error-testing, frontend, accessibilitat, panell]
---

# TG-95: a 360 px el botó de sortir tapava el desplegable d'idioma

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A 360 px «Tanca la sessió» passa a la segona línia de la barra i es dibuixava per sobre de la llista oberta: tocar una part de «Català» activava el botó de sortir.

## Causa

A la web cada `View` crea el seu context d'apilament. El `zIndex` de la llista només valia dins del `LanguageMenu`, i el germà posterior (`LogoutButton`) es pintava a sobre. Els tests de RNTL no calculen disposició ni apilament.

## Correcció

`zIndex: 1` a l'arrel del `LanguageMenu` en `placement="inline"`.

## Test de regressió

`LanguageMenu.test.tsx` comprova que l'arrel inline té un `zIndex` positiu.

## Lliçó

Cap: un desplegable que sobresurt s'ha de comprovar al navegador a 360 px.
