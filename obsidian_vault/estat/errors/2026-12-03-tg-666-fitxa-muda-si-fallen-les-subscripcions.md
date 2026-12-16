---
titol: "TG-666: si fallaven les subscripcions, l'estrella de la fitxa quedava desactivada sense dir per què"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-666"]
font: "Review d'AlexGa03 a la PR #218 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx::says why the star is disabled when the subscriptions fail, and a retry enables it"
commit: "2187af65"
llico: cap
etiquetes: [error-testing, esdeveniments, subscripcions, gestio-errors]
---

# TG-666: si fallaven les subscripcions, l'estrella de la fitxa quedava desactivada sense dir per què

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si `GET /api/me/subscriptions` fallava, l'estrella de la fitxa quedava apagada i desactivada, sense cap missatge ni reintent. Des del mapa no hi havia cap altre avís: el de «Tots» només és a l'Agenda i, al mòbil, el `Modal` de la fitxa el tapa.

## Causa

`useFollow` desactivava l'estrella quan faltaven les subscripcions, però no tractava l'error de la consulta. Només la capçalera de «Tots» ho explicava. Això incompleix `gestio-errors`: tot error ha de dir què ha passat i, si és transitori, oferir un reintent.

## Correcció

Commit `2187af65`: sota la capçalera de la fitxa, `events.subscription.unavailable` amb `StatusPanel` (el missatge del codi i, si és transitori, «Torna-ho a provar»), com a l'Agenda. Commit `32c153a1` (`fix(test)`): el test espera el reintent automàtic de la consulta (un 500 és transitori i es torna a demanar al cap d'un segon) abans de buscar l'avís.

## Test de regressió

`frontend/src/features/events/components/EventSheet.subscription.test.tsx`: `says why the star is disabled when the subscriptions fail, and a retry enables it`, `offers no retry when the failure of the subscriptions is not transient` i `says nothing about the subscriptions while they load or once they are here`.

## Lliçó

Cap: la norma ja és a `gestio-errors`. Quan un control es reutilitza en una altra pantalla, s'ha de portar també el seu estat d'error, no només el control.
