---
titol: "Sessió 2026-12-04 · TG-66 PR 2a i 2b: base SQLite, connexió, bàner i motor de la cua"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-66"]
font: "Taiga TG-66, tasques #789 i #790; decisions de Raquel (04/12/2026); branques feature/TG-66-2a-base i feature/TG-66-2b-outbox"
etiquetes: [sessio, offline, sqlite, outbox]
---

# Sessió 2026-12-04 · TG-66 PR 2a i 2b (base local i motor de la cua)

## Objectiu

Segona de les cinc PR apilades de TG-66, sobre `feature/TG-66-1-backend-web`. Inclou la base SQLite local, la connexió, el bàner de «sense connexió», l'esborrat en tancar la sessió (tasca #789) i el motor de la cua (tasca #790). Tot el codi és a `frontend/src/shared/offline/`. Detall: [[frontend#Mode offline]].

## Què s'ha fet

- **Dependències:** `expo-network` 58.0.6 i `fast-check` 4.11.0 (dev).
- **TDD:** qa-tester ha escrit i comitat tots els tests en vermell, i el subagent frontend els ha posat en verd sense tocar-los. Quatre comportaments van tenir el test després del codi. Raquel ho accepta: [[2026-12-04-tg-66-comportaments-sense-test-previ]].
- **Base i esborrat:**
  - `openOfflineDb`, amb la migració v1 (`outbox` i `query_cache`), i `wipeOfflineDb`, que crida `clearSession`;
  - magatzem en memòria per a la web sense aïllament.
- **Connexió i avís:**
  - `useConnectivity`, connectat a l'`onlineManager`;
  - `OfflineBanner` al layout `(app)`, amb el disseny i els textos aprovats per Raquel.
- **Motor de la cua:**
  - ordre FIFO, fusió condicional, reintents amb backoff, `failed` amb codi i `STALE_WRITE` amb `current`;
  - `useOutboxSync` (arrencada, pas a online i primer pla).
- **`useCurrentUser(enabled)`:** les suites del layout fan servir un `QueryClientProvider` real, amb el helper `__mocks__/currentUser.tsx`.
- **Dues revisions de reviewer-arquitectura:**
  - **Primera:** una troballa ALTA (cursa entre la fusió i el `drain`, amb pèrdua de dades) i cinc MITJANES (disparador perdut, excepcions de l'store, `drain` sense connexió, migració no idempotent i magatzem en memòria poc provat). Tot corregit amb el test en vermell primer.
  - **Segona:** una MITJANA (una operació recuperada de `sending` tornava a constar com a no intentada) i dues BAIXES de curses del `drain`. També corregides.
  - **Tercera:** aprovable. Queda com a risc acceptat una BAIXA: si hi ha un logout i un login mentre corre el `drain`, un error reintentable de la primera persona descarta la petició de `drain` de la segona i el `retryTimer`, que és compartit. Ho recupera el disparador següent (pas a online o primer pla), i el logout ja esborra la base.
- **Verificació:** jest dels fitxers tocats, 272 tests en verd; `pnpm typecheck` net; eslint net als fitxers tocats.
  - Stryker instrumentava 403 mutants i, per això, la PR s'ha partit:
    - `feature/TG-66-2a-base` (#789): 9 commits, 89 mutants;
    - `feature/TG-66-2b-outbox` (#790): 11 commits, 317 mutants.
  - L'historial s'ha reconstruït des de l'estat final: el diff de la 2b amb la branca original `feature/TG-66-2-base-outbox`, que es conserva com a còpia, és buit.
  - El score no es pot treure en local: [[2026-12-04-tg-66-stryker-local-dry-run-sense-memoria]].

## Decisions preses

- **De Raquel (04/12/2026):**
  - El `userId` surt de `useCurrentUser` fins a la PR 5.
  - La fusió només es fa sobre un create amb `attempts = 0`.
  - Textos i disseny del bàner aprovats.
  - A les suites del layout, un provider real.
  - Pas condicional a l'SQL per a la cursa de la fusió.
  - No es fa cap `drain` sense connexió.
  - S'accepten els tests escrits després del codi.
  - El mock `expo-sqlite.js` es queda com està.
  - Amb 403 mutants, es parteix la PR en la 2a i la 2b; la numeració continua d'1 a 5 (#238 1/5, #239 2a/5, #240 2b/5).
- **Tècniques:**
  - fusió superficial;
  - un `kind` sense executor es queda `pending`;
  - backoff amb base d'1 s i sostre de 5 min;
  - `INTERNAL_ERROR` per als errors que no són `AppError`;
  - una fila recuperada de `sending` compta com a intentada;
  - `jitter` a `shared/utils/backoff.ts`.

## Canvis al vault

- [[frontend]]
- [[2026-12-04-tg-66-requiremock-no-es-la-instancia-del-codi]]
- [[2026-12-04-tg-66-stryker-local-dry-run-sense-memoria]]
- [[2026-12-04-tg-66-comportaments-sense-test-previ]]

## Pendent / següents passos

- [ ] Raquel revisa les PR 2a i 2b. La PR 1 ja és oberta en esborrany (#238); la 2a i la 2b encara no tenen push.
- [ ] Quan es canvia entre la 2a i la 2b, cal fer `pnpm install`: la 2a no té `fast-check`.
- [ ] Esborrar la còpia `feature/TG-66-2-base-outbox` quan ja no calgui.
- [ ] La CI dona el score de Stryker. Si queda per sota del 70 % o la CI es talla per temps, es revisa quina capa cal partir més.
- [ ] Anotar a la descripció de la PR els quatre comportaments amb el test escrit després del codi.
- [ ] Prova manual (tasca #794): bàner i cua amb Android en mode avió i amb la web sense connexió. Té més sentit a la PR 3, quan hi hagi executors reals.
- [ ] PR 3 (`feature/TG-66-3-escriptures`, tasca #791): les escriptures de les features passen per la cua.

## US de Taiga

- TG-66 (tasques #789 i #790 a In progress)
