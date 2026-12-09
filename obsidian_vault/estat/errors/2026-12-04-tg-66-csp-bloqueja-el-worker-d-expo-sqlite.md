---
titol: "TG-66: la CSP de /admin/ bloqueja el worker d'expo-sqlite a la web"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66"]
font: "prova manual a Chrome de la tasca #788 (export web servit amb el static.conf del repo), 04/12/2026"
fase: prova-manual
capa: infra
regressio: "infra/scripts/test-admin-headers.sh"
commit: "8e570965"
llico: cap
etiquetes: [error-testing]
---

# La CSP de `/admin/` bloqueja el worker d'expo-sqlite i la base es queda penjada

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Es va servir l'export web amb el `static.conf` de la PR (COOP `same-origin`, COEP `credentialless` i `'wasm-unsafe-eval'`). La pàgina quedava aïllada (`crossOriginIsolated === true`) i el `.wasm` arribava com a `application/wasm`, però `openDatabaseAsync` no acabava mai. La consola de l'app no mostrava cap error; només Chrome registrava una violació de CSP `worker-src blob:`. Amb `pnpm web` (Metro, sense CSP) sí que funcionava.

## Causa

Quan la pàgina està aïllada, el runtime d'Expo crea el worker d'expo-sqlite des d'un URL `blob:`. La CSP del bloc `/admin/` no tenia `worker-src`, i per això s'hi aplicava `script-src 'self' 'wasm-unsafe-eval'`, que no permet `blob:`. La documentació d'expo-sqlite per a la web parla de COOP/COEP, però no de la CSP.

## Correcció

S'ha afegit `worker-src 'self' blob:` a la CSP de `location ^~ /admin/` (`infra/nginx-proxy-manager/static.conf`; decisió de Raquel, 04/12/2026). `script-src` no canvia. Vegeu [[nginx-proxy-manager#Aïllament entre orígens per a expo-sqlite (TG-66)]].

## Test de regressió

`infra/scripts/test-admin-headers.sh` ara exigeix `worker-src 'self' blob:`, i abans del canvi fallava amb `FAIL: la CSP de /admin/ no té worker-src`. Que la base s'obri de debò només es pot comprovar al navegador: és a la prova manual de la tasca #794 (sense xarxa a la web, `crossOriginIsolated` i una base que s'obre).

## Lliçó

És la primera vegada que passa i no cal canviar cap skill. Si a la web s'afegeix una altra llibreria amb workers o WASM, cal provar l'export servit per nginx amb la CSP real, no només `pnpm web`: Metro no envia la CSP.
