---
titol: "TG-361 · La sonda d'Internet posava en pausa les consultes E2E"
tipus: error-testing
estat: corregit
data: "2026-12-16"
us: ["TG-361"]
font: "Run `E2E mobile` de la PR #361 i reproducció del test de connectivitat al contenidor Docker"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/offline/useConnectivity.test.tsx"
commit: "2ffa39d1 (test), 50cbb566 (fix)"
llico: cap
etiquetes: [error-testing, e2e, android, offline]
---

# La sonda d'Internet posava en pausa les consultes E2E

## Símptoma

El flux d'esdeveniments de Maestro no trobava `event-row-00000000-0000-7000-8000-000000000361`. A la gravació, l'app mostrava «You're offline» i no carregava la llista.

## Causa

L'entorn E2E bloqueja l'accés a Internet, però permet la connexió de l'emulador amb l'API local a `10.0.2.2`. Android informava `isConnected: true` i `isInternetReachable: false`; la lògica global interpretava la sonda fallida com una desconnexió i TanStack Query deixava les consultes en pausa.

## Correcció

En builds `EXPO_PUBLIC_E2E_BUILD=true`, la sonda global d'Internet no marca l'app com a offline. `isConnected: false` encara es tracta com a desconnexió, i el comportament dels builds normals no canvia.

## Test de regressió

`frontend/src/shared/offline/useConnectivity.test.tsx`: comprova que l'API E2E continua accessible quan la sonda d'Internet falla i que el dispositiu sense connexió continua offline. Docker: `pnpm lint`, `pnpm typecheck` i el fitxer de test afectat, 15 tests passats. La CI completa de la PR queda pendent del push.

## Lliçó

En proves que permeten una API local però bloquegen Internet públic, l'estat de la sonda global no representa si el servei provat és accessible.
