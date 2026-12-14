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

A la web i fora de desenvolupament, `getGoogleRedirectUri()` hi afegeix `process.env.EXPO_BASE_URL`. El camí natiu no canvia.

El client web de Google Cloud ha de tenir autoritzades les URI de producció (`/admin/oauth/callback`) i de local (`http://localhost:8081/oauth/callback`).

Una primera correcció (`d327eac5`) afegia el prefix també amb `pnpm web`: Google tornava a `/admin/oauth/callback` i sortia «Unmatched Route», perquè Expo Router només treu `baseUrl` fora de desenvolupament (`stripBaseUrl`). Es va detectar a la prova manual.

## Test de regressió

`googleConfig.test.ts`: amb `Platform.OS` a `web` i `EXPO_BASE_URL` a `/admin`, el retorn acaba en `/admin/oauth/callback`; amb `NODE_ENV` a `development`, en `/oauth/callback`. El mock de `makeRedirectUri` imita la implementació web (resol contra l'origen). Que Google accepti la URI només es comprova al navegador.

## Lliçó

`experiments.baseUrl` no es comporta igual a `pnpm web` que al paquet exportat: tot canvi que en depengui s'ha de provar en un navegador en tots dos. El primer arreglo es va donar per bo a partir del README, sense executar-lo en desenvolupament.

Cas aïllat, sense canvi de skill: l'únic lloc que construeix un URL absolut amb `makeRedirectUri` és aquest, i ara té test. Els tests existents el mockejaven sense cap cas web.
