---
titol: "TG-705: retorn del login amb Google al panell web"
tipus: sessio
estat: vigent
data: "2026-12-13"
us: ["TG-705"]
font: "issue TG-705; branca feature/TG-705-redirect-admin"
etiquetes: [sessio, auth, frontend]
---

# Sessió 13/12/2026 · TG-705, retorn de Google a `/admin/oauth/callback`

## Objectiu

Corregir el bug crític que impedia entrar al panell d'administració web ([[2026-12-13-tg-705-retorn-de-google-sense-base-admin]]).

## Què s'ha fet

- `5cd7716a` (`test:`): test en vermell a `googleConfig.test.ts`.
- `d327eac5` (`fix:`): `getGoogleRedirectUri()` afegeix `EXPO_BASE_URL` a la web.
- Prova manual: en desenvolupament sortia «Unmatched Route». Nou `test:` en vermell i correcció perquè el prefix només s'afegeixi fora de desenvolupament.

## Decisions preses

Cap decisió d'arquitectura. Branca `feature/*` des de `develop` i no `hotfix/*` (decidit per la persona responsable).

## Verificació

- `pnpm jest src/features/auth --coverage=false`: 31 suites, 318 tests verds.
- ESLint i Prettier sobre els fitxers tocats i `pnpm typecheck`: verds.
- Export web de producció: el paquet conté `/admin/oauth/callback`.
- Export de producció obert a Chrome sense finestra: `/admin/oauth/callback` es reconeix i, amb un token fals, torna al login amb l'avís.
- No s'ha executat: suite sencera, mutation testing ni un login real complet.

## Canvis al vault

- Aquesta nota i la nota d'error.

## Pendent / següents passos

- [ ] Autoritzar a Google Cloud (client web) `https://perseida.duckdns.org:40431/admin/oauth/callback` i `http://localhost:8081/oauth/callback`.
- [ ] Push, PR cap a `develop`, review d'una altra persona i CI verda.
- [ ] Provar el login al panell de producció després del desplegament.

## US de Taiga

- TG-705 (issue)
