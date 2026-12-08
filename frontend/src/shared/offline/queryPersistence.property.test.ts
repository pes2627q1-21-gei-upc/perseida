/**
 * TG-66 PR 5a (TG-793, criteri 2): with fast-check, for any set of queries of the cache, the rows
 * written to the offline database are exactly the queries of the whitelist and no other one.
 * The oracle is the list of the whitelist written out here, not the code under test.
 */
import fc from 'fast-check';

type PersistModule = typeof import('./queryPersistence');
type DbModule = typeof import('./db');
type RqModule = typeof import('@tanstack/react-query');

const PERSISTED: ReadonlyArray<readonly unknown[]> = [
  ['events', 'active'],
  ['events', 'upcoming', 10],
  ['events', 'search', { categories: [], range: 30, near: null }],
  ['outings', 'list', {}],
  ['outings', 'detail', 'o1'],
  ['chat', 'messages', 'r1'],
  ['chat', 'room', 'r1'],
  ['direct-chat', 'messages', 'c1'],
  ['apod', 'today'],
  ['profile', 'me'],
  ['achievements', 'me'],
  ['users', 'me'],
];

const NOT_PERSISTED: ReadonlyArray<readonly unknown[]> = [
  ['events', 'subscriptions'],
  ['chat', 'rooms'],
  ['direct-chat', 'conversations'],
  ['profile', 'public', 'u2'],
  ['admin', 'users'],
  ['admin-users', 'list'],
  ['outings', 'delete', 'o1'],
];

const UNIVERSE = [...PERSISTED, ...NOT_PERSISTED];

const isExpectedPersisted = (queryKey: readonly unknown[]): boolean =>
  PERSISTED.some((allowed) => JSON.stringify(allowed) === JSON.stringify(queryKey));

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function load(): {
  persist: PersistModule;
  db: DbModule;
  QueryClient: RqModule['QueryClient'];
} {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = 'ios';
  return {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    persist: require('./queryPersistence') as PersistModule,
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    db: require('./db') as DbModule,
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    QueryClient: (require('@tanstack/react-query') as RqModule).QueryClient,
  };
}

describe('persistQueries writes only the whitelist (TG-793, criteri 2)', () => {
  it('for any set of distinct queries, the rows are exactly the persisted ones', async () => {
    const { persist, db, QueryClient } = load();

    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.constantFrom(...UNIVERSE), {
          selector: (queryKey) => JSON.stringify(queryKey),
        }),
        async (queryKeys) => {
          await db.wipeOfflineDb();
          const client = new QueryClient();
          const unsubscribe = persist.persistQueries(client, 'u1');

          for (const queryKey of queryKeys) client.setQueryData(queryKey, { value: 1 });
          await pause(30);

          const raw = await db.openOfflineDb();
          const rows = await raw.getAllAsync<{ key: string }>('SELECT key FROM query_cache');
          const expected = queryKeys
            .filter((queryKey) => isExpectedPersisted(queryKey))
            .map((queryKey) => JSON.stringify(queryKey))
            .sort();
          unsubscribe();

          expect(rows.map((row) => row.key).sort()).toEqual(expected);
        },
      ),
      { numRuns: 25 },
    );
  });
});
