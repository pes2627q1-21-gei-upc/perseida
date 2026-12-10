---
titol: "TG-849: el COOP same-origin trenca el login amb Google a la web"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-849", "TG-66"]
font: "prova manual a `pnpm web` (issue TG-849, 09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/auth/googleAuth.test.ts, OAuthCallbackScreen.test.tsx, frontend/__tests__/metroConfig.test.ts i infra/scripts/test-admin-headers.sh"
commit: "f53c503c"
llico: cap
etiquetes: [error-testing]
---

# El COOP `same-origin` trenca el login amb Google a la web

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A `http://localhost:8081` es podia triar el compte de Google, però la finestra emergent tornava a `/oauth/callback#id_token=...` amb «Unmatched Route» i l'app no rebia el token.

## Causa

La tasca 2/9 de la TG-66 va afegir `Cross-Origin-Opener-Policy: same-origin` (per aïllar la pàgina i usar `SharedArrayBuffer`). Amb aquest valor, la finestra emergent perd `window.opener` en passar per accounts.google.com, i `WebBrowser.maybeCompleteAuthSession()` no pot avisar l'app. A més, l'app veu `popupWindow.closed` com a `true` i dona el login per cancel·lat.

## Correcció

COOP `same-origin` es manté: és l'únic valor que deixa `crossOriginIsolated` a `true`, i sense ell `isOfflineStoragePersistent()` desactiva SQLite ([[0011-client-offline-sqlite-last-write-wins|ADR-0011]]). Un primer intent amb `same-origin-allow-popups` es va descartar a la review de la PR #284 per aquest motiu.

A la web, el login amb Google és una redirecció sencera: `performGoogleOAuthFlow()` desa `state` i `nonce` a `sessionStorage` i va a Google a la mateixa pestanya. Google torna a `/oauth/callback` (`src/app/oauth/callback.tsx`), que comprova la resposta amb `completeGoogleWebRedirect()` i acaba el login amb `completeGoogleSignIn()`. Els errors tornen a `/login` com a `notice`. Vegeu [[nginx-proxy-manager#Aïllament entre orígens per a expo-sqlite (TG-66)]].

## Test de regressió

`googleAuth.test.ts` (redirecció, `state`, `nonce`, un sol ús, cancel·lació), `OAuthCallbackScreen.test.tsx`, `metroConfig.test.ts` i `test-admin-headers.sh` (COOP `same-origin` exacte, també a `/admin/oauth/callback`). Que el login acabi de debò només es comprova al navegador.

## Lliçó

Els tests de capçaleres no cobrien el flux de login amb finestra emergent. Cap canvi de skill. Si es tornen a tocar COOP o COEP, cal provar el login amb Google a la web i comprovar `crossOriginIsolated` a la consola.
