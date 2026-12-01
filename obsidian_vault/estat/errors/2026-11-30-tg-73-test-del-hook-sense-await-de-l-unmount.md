---
titol: "TG-73: test del hook sense `await unmount()` (RNTL 14 és asíncron)"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-73"]
font: "Sessió de TG-73 (30/11/2026)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/auth/hooks/useDeviceRegistration.test.tsx"
commit: "7e6f864d"
llico: cap
etiquetes: [error-testing]
---

# TG-73: test del hook sense `await unmount()` (RNTL 14 és asíncron)

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un test del hook `useDeviceRegistration` cridava `unmount()` sense `await`; amb React Native Testing Library 14 `unmount` és asíncron.

## Causa

Es va escriure `unmount()` com a síncron, com en versions anteriors de RNTL. A la versió 14 retorna una promesa.

## Correcció

El test fa `await unmount()` (`7e6f864d`) i es formaten i s'ajusten els tests nous per al lint.

## Test de regressió

`frontend/src/features/auth/hooks/useDeviceRegistration.test.tsx`.

## Lliçó

Cas aïllat: en RNTL 14, `render`, `unmount` i els esdeveniments s'han d'esperar amb `await`. No cal canviar cap skill de moment.
