---
titol: "TG-66: review de manelav a la pila"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-66", "TG-793"]
font: "reviews de manelav a les PR #239, #249, #250 i #271 (09/12/2026)"
etiquetes: [sessio, offline, review]
---

# Sessió 2026-12-09 · TG-66: review de manelav

## Objectiu

Atendre només la review de manelav (la resta es descarten) amb el mínim de reviews descartades pels `push`: tots els canvis van en commits nous al capdamunt de la pila (`feature/TG-66-5b-ui-offline`), de manera que només es descarta la #272.

## Què s'ha fet

- #239: test parametritzat (`features/offline/offlineAwareHooks.test.tsx`): els 21 hooks de lectura sense connexió i sense dades donen `NETWORK_ERROR`. Viu a `features/` perquè `shared/` no pot importar de `features/`.
- #249: `arquitectura/frontend.md` (secció «Sala de xat») alineada amb l'[[0046-xat-a-la-cua-persistent-del-client|ADR-0046]]: bombolles `sending`/`failed`, sense `uncertain` ni `outcomeOf`, reintent per la cua.
- #250: l'estat `closed` del xat (sala i xat directe) té un text en una regió viva `polite`, anunciat a iOS (WCAG 4.1.3).
- #271 (1): decisió de la persona, es conserva la cua si entra la mateixa persona. `offlineOwner` recorda el `sub` del token; `prepareOfflineForSignIn` només esborra si és un altre, o si no hi ha amo.
- #271 (2): `useQueryPersistence` fa l'evicció en qualsevol canvi de persona respecte de la de la cache (seqüència `undefined → u1 → u2`).
- #271 (3): l'esborrat del login té límit de 3 s i deixa traça (`wipeWithoutBlocking`).

## Pendent

- Descripció de la #240 desfasada (`abandon()` és a la 2b; hi ha tres `fix:` amb nota d'error). No és codi: l'ha d'actualitzar qui n'és responsable.
- Merge conjunt de la #248 i la #249 (`abandon()` i la lectura del quiz depenen de les de dalt).
- Els canvis són a la 5b i no a cada capa: cal fusionar la pila sencera.
