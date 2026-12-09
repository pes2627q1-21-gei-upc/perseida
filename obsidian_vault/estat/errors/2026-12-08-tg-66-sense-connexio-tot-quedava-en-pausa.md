---
titol: "Sense connexió no es podia tancar la sessió"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-66"]
font: "review de saimonSaysClapYourHands a la PR #239 (08/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/auth/hooks/useLogout.test.tsx"
commit: "c62ba36b"
llico: cap
etiquetes: [error-testing]
---

# Connectar `onlineManager` va posar en pausa el tancament de sessió

## Símptoma

Sense connexió, el botó de tancar la sessió quedava ocupat i els tokens, la cua i la cache continuaven al dispositiu. Les pantalles sense dades semblaven buides.

## Causa

Amb `onlineManager` connectat a la xarxa, TanStack Query deixa en pausa les mutacions i consultes amb el `networkMode` per defecte: no carreguen ni fallen.

## Correcció

Mutacions amb `networkMode: 'always'` i consultes amb `offlineAware` ([[frontend#Mode offline]]).

## Test de regressió

`frontend/src/features/auth/hooks/useLogout.test.tsx`, `frontend/src/shared/api/offlineAware.test.tsx` i `frontend/src/features/events/hooks/useEvents.offline.test.tsx`.

## Lliçó

Un canvi global (com connectar `onlineManager`) s'ha de provar amb les pantalles i accions que ja existien, no només amb les noves.
