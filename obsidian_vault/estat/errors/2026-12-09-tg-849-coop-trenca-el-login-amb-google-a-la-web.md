---
titol: "TG-849: el COOP same-origin trenca el login amb Google a la web"
tipus: error-testing
estat: corregit
data: "2026-12-09"
us: ["TG-849", "TG-66"]
font: "prova manual a `pnpm web` (issue TG-849, 09/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/__tests__/metroConfig.test.ts i infra/scripts/test-admin-headers.sh"
commit: "f65fbb32"
llico: cap
etiquetes: [error-testing]
---

# El COOP `same-origin` trenca el login amb Google a la web

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A `http://localhost:8081` es podia triar el compte de Google, però la finestra emergent tornava a `/oauth/callback#id_token=...` amb «Unmatched Route» i l'app no rebia el token.

## Causa

La tasca 2/9 de la TG-66 va afegir `Cross-Origin-Opener-Policy: same-origin` (per aïllar la pàgina i usar `SharedArrayBuffer`). Amb aquest valor, la finestra emergent perd `window.opener` en passar per accounts.google.com, i `WebBrowser.maybeCompleteAuthSession()` no pot avisar l'app. Només `same-origin-allow-popups` no n'hi ha prou: la pàgina del callback tampoc no pot tenir COOP `same-origin`.

## Correcció

`same-origin-allow-popups` a tot, i cap COOP a `/oauth/callback` (Metro) i a `/admin/oauth/callback` (`static.conf`). Vegeu [[nginx-proxy-manager#Aïllament entre orígens per a expo-sqlite (TG-66)]].

## Test de regressió

`metroConfig.test.ts` (vermell abans del canvi: COOP `same-origin` a totes les rutes) i `test-admin-headers.sh`. Que el login acabi de debò només es comprova al navegador (prova manual de la tasca 9/9 de la TG-66).

## Lliçó

Els tests de capçaleres no cobrien el flux de login amb finestra emergent. Cap canvi de skill; si es tornen a tocar COOP/COEP, cal provar el login amb Google a la web.
