---
titol: "El text d'un botó queda a l'esquerra quan ocupa més d'una línia"
tipus: error-testing
estat: corregit
data: "2026-12-16"
us: ["TG-968"]
font: "Prova manual al web, issue TG-968"
fase: prova-manual
capa: frontend
regressio: "frontend/src/shared/ui/GelChip.test.tsx::centres its label"
commit: "7e48643e"
llico: cap
etiquetes: [error-testing, frontend, tg-968]
---

# El text d'un botó queda a l'esquerra quan ocupa més d'una línia

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `corregit`. Lliçó: `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Al filtre del mapa, «Lluvia de estrellas» es veia centrat amb la finestra ampla i enganxat a l'esquerra quan el text passava a dues línies.

## Causa

El contenidor centrava el bloc de text, però el `Text` no tenia `textAlign: 'center'`. Amb una sola línia no es nota.

## Correcció

`textAlign: 'center'` al label de `GelChip`, `GelButton`, `GelSegmented`, `QuietButton`, les accions d'`EventActionBar` i el desplegable de filtres de `MapControls`.

## Test de regressió

Un test «centres its label» (`TG-968`) al fitxer de test de cadascun dels sis components.

## Lliçó

Cas aïllat: no cal ampliar cap skill ni convenció.
