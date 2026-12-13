---
titol: "TG-705: el retorn del login amb Google a la web perd el prefix /admin"
tipus: error-testing
estat: corregit
data: "2026-12-13"
us: ["TG-705", "TG-585"]
font: "prova manual del login de TG-343 a producció (issue TG-705, 30/11/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/auth/googleConfig.test.ts"
commit: "d327eac5"
llico: cap
etiquetes: [error-testing]
---

# El retorn del login amb Google a la web perd el prefix `/admin`

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Al panell d'administració de producció, Google acceptava el compte i tornava a `/oauth/callback`, fora de l'SPA. NPM enviava la petició al backend, que responia 404. Ningú no podia entrar al panell. L'app mòbil no n'estava afectada.

## Causa

A la web, `makeRedirectUri()` d'`expo-auth-session` resol el camí només contra `window.location.origin` i ignora `experiments.baseUrl` (`/admin`).

## Correcció

A la web, `getGoogleRedirectUri()` hi afegeix `process.env.EXPO_BASE_URL`. El camí natiu no canvia.

Com que `pnpm web` també serveix l'app sota `/admin/`, el client web de Google Cloud ha de tenir autoritzades les URI de redirecció de producció i de local, totes dues acabades en `/admin/oauth/callback`.

## Test de regressió

`googleConfig.test.ts`: amb `Platform.OS` a `web` i `EXPO_BASE_URL` a `/admin`, el retorn acaba en `/admin/oauth/callback`. El mock de `makeRedirectUri` imita la implementació web (resol contra l'origen). Que Google accepti la URI només es comprova al navegador.

## Lliçó

Cas aïllat, sense canvi de skill: l'únic lloc que construeix un URL absolut amb `makeRedirectUri` és aquest, i ara té test. Els tests existents el mockejaven sense cap cas web.
