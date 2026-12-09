---
titol: "TG-66: quatre comportaments de la PR 2 sense test en vermell abans del feat"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66"]
font: "revisió de reviewer-arquitectura de la PR 2 de TG-66; decisió de Raquel, 04/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline/OfflineBanner.test.tsx, useConnectivity.test.tsx, db.test.ts; src/features/auth/hooks/useCurrentUser.test.tsx"
commit: "405b09dd, f6508acc, 83dd8a57, 33dc905a"
llico: cap
etiquetes: [error-testing]
---

# Quatre comportaments de la PR 2 sense test en vermell abans del `feat:`

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La revisió de la PR 2 (ADR-0028) va trobar quatre comportaments que van entrar en un `feat:` sense cap test en vermell abans:

| Comportament | Commit del codi | Test, escrit després |
|---|---|---|
| Anunci a iOS del bàner (`announceForAccessibility`) | `ab5dbc09` | `b7147ea3` |
| Lectura inicial `getNetworkStateAsync` a l'`onlineManager` | `28a549b3` | `22480982` |
| `wipeOfflineDb` buida el magatzem en memòria | `435f01d4` | `07a7bc4c` |
| `useCurrentUser(enabled)` | `86593c4e` | `d54bb783` |

## Causa

El subagent frontend hi va afegir aquest comportament mentre implementava el verd. Ho va fer per necessitats que el contracte no havia previst: l'accessibilitat a iOS, una arrencada sense xarxa, la web sense aïllament i el moment en què el guard renova els tokens. No va retornar a qa-tester per demanar el test abans. Els tests van arribar després, quan es van buscar els mutants que sobreviurien.

## Correcció

Raquel accepta els quatre comportaments amb el test posterior (04/12/2026). Els hashes de la taula són els de la branca original `feature/TG-66-2-base-outbox`, que no s'ha pujat al remot.

En partir la PR 2 (403 mutants) en la 2a i la 2b, s'ha reconstruït l'historial a partir de l'estat final del codi. Ara cada `test:` va abans del seu `feat:`: el bàner, `405b09dd` → `2f8cbb02`; la connexió, `f6508acc` → `57256a86` (2a); el buidatge de la memòria, `83dd8a57` → `b668a7d9`; `useCurrentUser(enabled)`, `33dc905a` → `4a6a1d72` (2b). Tot i això, aquests tests es van escriure després del codi. Cal anotar-ho a la descripció de les PR 2a i 2b.

## Test de regressió

Els tests de la taula. Tots passen i maten el mutant corresponent.

## Lliçó

És la primera vegada que passa, i no es canvia cap skill. Si es torna a repetir, l'encàrrec al subagent de verd ha de dir explícitament que qualsevol comportament que no exigeixi un test ja escrit s'ha de retornar com a pregunta. No s'ha d'implementar.
