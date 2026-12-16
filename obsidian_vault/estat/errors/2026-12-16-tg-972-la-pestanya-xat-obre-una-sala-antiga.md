---
titol: "TG-972: la pestanya Xat obria una sala antiga i l'error de la sala no marxava"
tipus: error-testing
estat: corregit
data: "2026-12-16"
us: ["TG-972"]
font: "Prova manual de Raquel, 16/12/2026"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/navigation/__tests__/chatTabStale.test.tsx"
commit:
llico: cap
etiquetes: [error-testing]
---

# TG-972: la pestanya Xat obria una sala antiga i l'error de la sala no marxava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'obrir un xat des de la fitxa d'un esdeveniment, la icona de Xat mostrava aquella sala i no la llista. Si la sala havia refusat la persona, subscriure's i tornar-hi mostrava el mateix error.

## Causa

La sala oberta des d'una altra pestanya quedava muntada a la pila de la pestanya Xat, amb el seu estat (`revoked`).

## Correcció

- La icona de Xat treu les sales de la pila (`popTo('index')`). Cal `source: undefined`: la pestanya hi posa la seva clau, que la pila del xat no té, i l'acció s'ignora.
- Cada visita munta la sala de nou (`useVisit`).

## Test de regressió

`chatTabStale.test.tsx`, amb l'`AppLayout` real, per a la sala d'un esdeveniment i la d'una sortida. Verificat a la CI de la PR #360.

## Enrere des de la fitxa

Un primer intent retallava la pila en muntar la sala i fallava a la CI: en aquell moment la pila encara no té la sala nova. Es fa en rebre el focus (`useFocusEffect`).

## Lliçó

Cap.
