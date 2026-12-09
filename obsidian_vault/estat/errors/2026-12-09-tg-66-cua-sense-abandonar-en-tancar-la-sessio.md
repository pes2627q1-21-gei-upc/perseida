---
titol: "TG-66: la cua seguia enviant després de tancar la sessió"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-66"]
font: "Review de la PR #240, 09/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/outbox.test.ts"
commit: "feature/TG-66-2b-outbox, fix(offline): el drain s'abandona en esborrar les dades"
llico: cap
etiquetes: [error-testing]
---

# La cua seguia enviant després de tancar la sessió

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'un logout, el temporitzador de reintent o un `drain` demanat per una altra persona podien enviar operacions amb el token de la sessió següent.

## Causa

El motor no s'enterava de l'esborrat de les dades. Els tests de la capa només cobrien el `drain` sense logout.

## Correcció

`wipeOfflineDb()` avisa el motor (`onOfflineWipe`) i aquest abandona el `drain`, el reintent i el `drain` demanat. Es veu a [[frontend]].

## Test de regressió

`outbox.test.ts`, bloc «the session that ends». Sense `abandon()`, falla.

## Lliçó

Cap: és la primera vegada que passa.
