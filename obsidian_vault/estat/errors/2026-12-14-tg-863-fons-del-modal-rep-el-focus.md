---
titol: "TG-863: a la web el fons del desplegable d'idioma rebia el focus de teclat"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-863"]
font: "Revisió d'arquitectura de TG-863 (14/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/language/components/LanguageMenu.test.tsx (el fons no rep el focus i va després de la llista)"
commit: ""
llico: cap
etiquetes: [error-testing, frontend, accessibilitat]
---

# TG-863: a la web el fons del desplegable d'idioma rebia el focus de teclat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En obrir el desplegable a la web, el focus anava a un element invisible a pantalla completa, sense nom ni anell, i Enter tancava la llista (WCAG 2.4.7 i 4.1.2).

## Causa

react-native-web posa `tabIndex=0` a tot `Pressable`, per damunt de `focusable={false}`, i la trampa de focus del `Modal` enfoca el primer descendent que pot.

## Correcció

El fons porta `tabIndex={-1}` i va després de la llista, que té `zIndex` per quedar a sobre. A la mateixa revisió: nom al diàleg web, retorn del focus al botó a iOS i Android i tancament en canviar l'amplada.

## Test de regressió

`LanguageMenu.test.tsx`, bloc «modal and keyboard (TG-863 review)».

## Lliçó

Cap: el comportament queda descrit a [[frontend#Selector d'idioma i preferència (TG-92)]].
