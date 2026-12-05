---
titol: "TG-55: la fase lunar es perdia a l'etiqueta del lector de pantalla"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-55"]
font: "Review d'accessibilitat de les PR #222–#223"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/details/EventDetailsScreen.test.tsx::announces the lunar phase in the illumination card"
commit: "8ddff96c, 724a344c, adc1594d"
llico: cap
etiquetes: [error-testing, accessibilitat]
---

# TG-55: la fase lunar es perdia a l'etiqueta del lector de pantalla

> [!info] Fases
> `review` · corregit. Lliçó: cap canvi de skill necessari; vegeu [[retroalimentacio-de-testing]].

## Símptoma

El disc de fase de la Lluna tenia etiquetes localitzades de creixent/minvant, però VoiceOver i TalkBack no les rebien quan es mostrava dins de la targeta d'il·luminació.

## Causa

`InstrumentCard` és un únic element accessible i amaga els descendents per evitar lectures duplicades. `PhaseDisc` era un accessori d'aquesta targeta; la seva etiqueta pròpia quedava amagada perquè l'etiqueta del pare només incloïa il·luminació i percentatge.

## Correcció

La descripció accessible de la targeta inclou ara la fase localitzada quan es coneixen tant la il·luminació com la direcció. La fase no s'afegeix quan falta alguna de les dues dades.

## Test de regressió

`EventDetailsScreen.test.tsx` comprova a la pantalla muntada que la targeta anuncia tant Lluna creixent com minvant. Les proves dirigides d'aquesta pantalla i de `instrumentSpecs` passen.

## Lliçó

Quan un component accessible pare amaga els seus descendents, cal provar l'etiqueta final del pare en la pantalla integrada; provar només l'etiqueta del fill no demostra que la persona la pugui sentir.
