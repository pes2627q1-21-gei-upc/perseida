---
titol: "Sessió 2026-12-05 · TG-66 PR 5a: cache de lectura persistent"
tipus: sessio
estat: vigent
data: "2026-12-05"
us: ["TG-66", "TG-793"]
font: "Taiga TG-66, tasca #793 (7/9); branca feature/TG-66-5a-cache-lectura, apilada sobre feature/TG-66-4b-xat-directe"
etiquetes: [sessio, offline, cache, frontend]
---

# Sessió 2026-12-05 · TG-66 PR 5a (cache de lectura)

## Objectiu

Primera meitat de la PR 5 de TG-66 (tasca #793, 7/9). La segona meitat (5b: UI de pendents, fallides, conflictes i indicador de frescor, més QA i vault de 8/9 i 9/9) queda per a una altra sessió. Detall a [[frontend#Mode offline]].

## Què s'ha fet

- **Commits (en vermell, després en verd):** `d872d2b4` i `1d1da9cb` per a `shared/offline/queryPersistence.ts`; `150fcf2c` i `65a437d4` per al hook `useQueryPersistence` i el cablejat a `(app)/_layout.tsx`.
- **Tests:** 29 de `queryPersistence` (taula de llista blanca, round trip, aïllament per usuari, `findCachedUserId`, esborrat, web sense aïllament, fast-check) i 6 de `useQueryPersistence`. `pnpm jest src/shared/offline`: 244 tests verds; `pnpm typecheck` i `pnpm eslint` sobre els fitxers tocats, exit 0.
- **Cobertura del codi nou:** `queryPersistence.ts` 95,8 % de línies i 100 % de branques; `useQueryPersistence.ts` 100 %.
- **Vault:** secció PR 5a a [[frontend#Mode offline]].

- **08/12/2026:** rebase sobre la 4b actual i correcció del `gcTime` (`20ee2415`, `dcb58565`; [[2026-12-08-tg-793-consultes-fora-de-memoria]]).

## Decisions

- **Sense dependència nova:** no s'ha afegit `@tanstack/query-persist-client-core`. Es fa servir `dehydrate`/`hydrate` de `@tanstack/react-query` 5.104.2 (regla 6 d'AGENTS.md).
- **Llista blanca per prefix:** `isPersistedQuery` accepta segments extra (com `partialMatchKey` de TanStack).
- **Tests en vermell amb `tsc` vermell:** els tests de `queryPersistence` no compilaven fins al `feat:` (TS2307). Es commit així segons ADR-0028.
- **Sense test de desubscripció:** `persistQueries` retorna la funció d'unsubscribe, però cap criteri de la US ho demana.
- **Tot el que és obvi, decidit sense preguntar:** format de `data` (estat de `dehydrate` per consulta), escriptures asíncrones provades amb `waitFor`, exports tal com diu la spec.

## Limitacions i incidències

- **`userId` al primer render:** si arriba ja al primer render, `useQueryPersistence` persisteix sense restaurar. En arrencada en fred no passa (l'usuari arriba de la cache). Decisió no fixada per la persona: cal validar-la a la review.
- **Avís de Jest «worker process has failed to exit gracefully»:** present també en les suites del mòdul offline anteriors. No l'he investigat.
- **Cobertura de funcions 81,8 % a `queryPersistence.ts`** (una línia sense cobrir, la 55). La cobertura de línies i branques supera el 90 %.
- **Sense push, PR ni merge.** Els commits són locals a la pila.

## Pendent

- **Per a la persona:** validar la decisió de `userId` al primer render; validar la llista blanca (sobretot `chat.room` i `outings.detail`).
- **5b:** UI de pendents, fallides i conflictes en ca/es/en; indicador «actualitzat el…» als lectors de la cache; avís de persistència; propietats del last-write-wins; prova manual.
- **Mutation testing de 5a:** no executat aquí. Cal mesurar amb `pnpm test:mutation` en local abans d'obrir la PR, només sobre els fitxers tocats.
