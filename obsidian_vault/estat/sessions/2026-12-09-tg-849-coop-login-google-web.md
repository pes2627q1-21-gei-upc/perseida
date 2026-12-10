---
titol: "TG-849: login amb Google a la web i COOP"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-849", "TG-66"]
font: "issue TG-849 de Taiga"
etiquetes: [sessio, web, auth]
---

# Sessió 2026-12-09 · TG-849: login amb Google a la web

## Objectiu

Arreglar el login amb Google a la web, que es quedava a «Unmatched Route» per la capçalera COOP `same-origin` de la TG-66.

## Què s'ha fet

- Branca `feature/TG-849-coop-login-google-web` des d'`origin/develop` (el `develop` local era vell).
- Metro: COOP `same-origin-allow-popups`, i cap COOP a `/oauth/callback`. Test en vermell abans (`metroConfig.test.ts`).
- `static.conf`: mateix canvi a `/admin/` i nou `location = /admin/oauth/callback` sense COOP. `test-admin-headers.sh` actualitzat abans, amb comparació exacta del valor de COOP (abans comparava per prefix).
- README d'infra (ca/es/en), [[nginx-proxy-manager]], ADR-0011 i la nota [[2026-12-09-tg-849-coop-trenca-el-login-amb-google-a-la-web]].

## Pendent

- `test-admin-headers.sh` no s'ha pogut executar en local (sense Docker): el verifica la CI (job `proxy`).
- Prova manual del login amb Google a `pnpm web` i desplegat (el CD instal·la `static.conf`, ADR-0045).

## Review de la PR #284 (10/12/2026)

- L'oorbea va demanar canvis: `same-origin-allow-popups` deixa `crossOriginIsolated` a `false` i desactiva SQLite a la web. Decisió de Raquel: login web per redirecció sencera i COOP `same-origin` a tot arreu.
- Revertits `metro.config.js` i `static.conf`; nova ruta `src/app/oauth/callback.tsx`, `completeGoogleWebRedirect()` a `googleAuth.ts` i `completeGoogleSignIn.ts` (compartit amb `login.tsx`). Clau d'i18n `auth.signingIn`.
- Corregida la nota [[nginx-proxy-manager]]: el CD instal·la `static.conf` ([[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045]]).
- Pendent: prova manual del login amb Google a `pnpm web` i desplegat, amb `crossOriginIsolated === true`.
