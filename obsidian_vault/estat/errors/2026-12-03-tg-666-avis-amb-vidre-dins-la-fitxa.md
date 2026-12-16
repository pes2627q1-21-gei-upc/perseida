---
titol: "TG-666: l'avís de subscripcions no disponibles posava vidre dins la fitxa i, en pantalla ampla, li treia alçada"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-666"]
font: "Review de raquelrubiosuarez a la PR #218 (03/12/2026)"
fase: review
capa: frontend
regressio: "3dc09064"
commit: "9dd0491e"
llico: cap
etiquetes: [error-testing, esdeveniments, mapa, estetica]
---

# TG-666: l'avís de subscripcions no disponibles posava vidre dins la fitxa i, en pantalla ampla, li treia alçada

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Quan fallaven les subscripcions, la fitxa (`EventSheet`) mostrava l'avís amb `StatusPanel`. El `GlassPanel` propi de `StatusPanel` quedava dins del de la fitxa (vidre dins de vidre). L'arrel de `StatusPanel` té `flex: 1`, i en mode `side` competia amb el `ScrollView` de la fitxa: el contingut quedava amb la meitat de l'alçada mentre hi havia l'avís.

## Causa

Es va reutilitzar `StatusPanel`, pensat per a l'estat d'una pantalla sencera, dins d'una capa que ja és vidre. Cap test cobria l'avís en mode `side`.

## Correcció

Commit `9dd0491e`: a la fitxa, l'avís va en línia, sense panell propi i sense créixer. Porta el text `events.subscription.unavailable`, el missatge de l'error amb `SubscriptionError` (rol `alert`, regió viva) i un `GelButton` de reintent només si l'error és transitori.

## Test de regressió

`3dc09064`, a `EventSheet.subscription.test.tsx`: amb `side`, només hi ha una capa de vidre (un `BlurView`), i el primer ancestre de l'avís que creix és la columna de la fitxa, amb el contingut.

## Lliçó

Cap: la regla «Vidre només en capes flotants» d'`estetica-frutiger-cosmo` ja ho prohibeix. Un component de la UI compartida que porta el seu vidre i ocupa tot l'espai no s'ha de posar dins d'una altra capa de vidre.
