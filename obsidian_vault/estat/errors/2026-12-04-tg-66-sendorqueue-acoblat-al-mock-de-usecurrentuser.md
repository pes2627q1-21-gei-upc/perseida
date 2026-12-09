---
titol: "TG-66: els tests d'EventSheet (TG-666) fallen perquè sendOrQueue importava currentUserKeys del mòdul del hook"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66", "TG-666"]
font: "jest de src/features/events a la PR 3 de TG-66, després del rebase sobre develop amb la #218, 04/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx"
commit: "daea3161"
llico: cap
etiquetes: [error-testing]
---

# `sendOrQueue` acoblat al mock de `useCurrentUser`

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de rebasar la pila sobre `develop` (que ja tenia la #218, TG-666), 4 tests d'`EventSheet.subscription.test.tsx` fallen a la PR 3 amb «Unable to find … selected state: true» i sense el text del 409.

## Causa

El test de TG-666 mockeja el mòdul `useCurrentUser` sencer i només hi deixa `useCurrentUser`. El `useToggleSubscription` nou passa per `sendOrQueue`, que llegia `currentUserKeys` d'aquell mateix mòdul. Amb el mock, `currentUserKeys` és `undefined`, i `currentUserKeys.me()` llança un `TypeError` dins del `mutationFn`, de manera que l'optimista es desfà.

## Correcció

`currentUserKeys` passa a un mòdul propi (`features/auth/currentUserKeys.ts`), i el hook el reexporta (`848918fc`). No es toca el test de l'altra US (decisió de l'agent).

## Test de regressió

`EventSheet.subscription.test.tsx` (14 de 14).

## Lliçó

És la primera vegada, i no es canvia cap skill. Les claus de TanStack Query que fan servir altres mòduls no haurien de viure al mateix fitxer que un hook que els tests mockegen sencer.
