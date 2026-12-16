/**
 * TG-66 PR 5a (TG-793): the persisted query cache. Its rows go to the SQLite of the offline mode
 * (`__mocks__/expo-sqlite.js`, on the SQLite of Node). The whitelist of queries, the writes per
 * person, the restore after a restart, the lookup of the person at a cold start and the wipe on
 * logout are checked here; the properties over generated keys are in queryPersistence.property.test.ts.
 */
import type * as SQLite from 'expo-sqlite';

type PersistModule = typeof import('./queryPersistence');
type DbModule = typeof import('./db');
type RqModule = typeof import('@tanstack/react-query');
type SQLiteMock = { openDatabaseAsync: jest.MockedFunction<typeof SQLite.openDatabaseAsync> };

interface Row {
  user_id: string;
  key: string;
  data: string;
  updated_at: string;
}

interface Loaded {
  persist: PersistModule;
  db: DbModule;
  sqlite: SQLiteMock;
  QueryClient: RqModule['QueryClient'];
}

/** Fresh modules on the platform of the test (the database is memoised per module instance). */
function load(os: 'ios' | 'web' = 'ios', crossOriginIsolated?: boolean): Loaded {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = os;
  (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated = crossOriginIsolated;
  return {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    persist: require('./queryPersistence') as PersistModule,
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    db: require('./db') as DbModule,
    sqlite: jest.requireMock('expo-sqlite') as SQLiteMock,
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    QueryClient: (require('@tanstack/react-query') as RqModule).QueryClient,
  };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries the assertion while the asynchronous writes to the database are still going. */
async function eventually(assertion: () => Promise<void> | void): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      await assertion();
      return;
    } catch (error) {
      lastError = error;
      await pause(10);
    }
  }
  throw lastError;
}

async function rowsOf(db: DbModule): Promise<Row[]> {
  const raw = await db.openOfflineDb();
  return raw.getAllAsync<Row>(
    'SELECT user_id, key, data, updated_at FROM query_cache ORDER BY user_id, key',
  );
}

afterEach(() => {
  delete (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
});

describe('isPersistedQuery (TG-793, whitelist)', () => {
  it.each([
    [['events', 'active'], true],
    [['events', 'upcoming', 10], true],
    [['events', 'search', { categories: [], range: 30, near: null }], true],
    // With the position of the device in the key it is not stored (review de la PR #272).
    [
      ['events', 'search', { categories: [], range: 30, near: { latitude: 1, longitude: 2 } }],
      false,
    ],
    [['outings', 'list', { page: 1 }], true],
    [['outings', 'detail', 'o1'], true],
    [['chat', 'messages', 'r1'], true],
    [['chat', 'room', 'r1'], true],
    [['direct-chat', 'messages', 'c1'], true],
    [['apod', 'today'], true],
    [['profile', 'me'], true],
    [['achievements', 'me'], true],
    [['users', 'me'], true],
    [['follows', 'me', 'ids'], true],
    [['follows', 'me', 'counts'], true],
    // The lists are the way to the history without connection (review de la PR #271).
    [['events', 'subscriptions'], true],
    [['chat', 'rooms'], true],
    [['direct-chat', 'conversations'], true],
    [['profile', 'public', 'u2'], false],
    // The lists of followers and followed are never kept: they are not a history to read offline.
    [['follows', 'list', 'followers', 'u2'], false],
    [['follows', 'list', 'following', 'u2'], false],
    [['admin', 'users'], false],
    [['admin-users', 'list'], false],
    [['outings', 'delete', 'o1'], false],
  ])('classifies %j as persisted=%s', (queryKey, expected) => {
    const { persist } = load();

    expect(persist.isPersistedQuery(queryKey)).toBe(expected);
  });
});

describe('persistQueries and restoreQueries (TG-793, criteris 3 i 4)', () => {
  it('persists events.active with its update time and restores the same data after a restart', async () => {
    const { persist, db, QueryClient } = load();
    const payload = { events: [{ id: 'e1', startsAt: '2026-12-10T20:00:00.000Z' }] };
    const updatedAt = Date.parse('2026-12-04T10:00:00.000Z');
    const beforeRestart = new QueryClient();
    persist.persistQueries(beforeRestart, 'u1');

    beforeRestart.setQueryData(['events', 'active'], payload, { updatedAt });

    await eventually(async () => {
      const rows = await rowsOf(db);
      expect(rows.map(({ user_id, key, updated_at }) => ({ user_id, key, updated_at }))).toEqual([
        {
          user_id: 'u1',
          key: JSON.stringify(['events', 'active']),
          updated_at: '2026-12-04T10:00:00.000Z',
        },
      ]);
      expect(rows[0]?.data).toContain('"e1"');
    });

    // The restart: a new client; the database (the disk) is the same.
    const afterRestart = new QueryClient();
    await persist.restoreQueries(afterRestart, 'u1');

    expect(afterRestart.getQueryData(['events', 'active'])).toEqual(payload);
    expect(afterRestart.getQueryState(['events', 'active'])?.dataUpdatedAt).toBe(updatedAt);
  });

  it('also stores what was already loaded when it starts, as users.me is (review de la PR #271)', async () => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    client.setQueryData(['users', 'me'], { id: 'u1' });
    client.setQueryData(['profile', 'public', 'u2'], { id: 'u2' });

    persist.persistQueries(client, 'u1');

    await eventually(async () => {
      expect((await rowsOf(db)).map((row) => row.key)).toEqual([JSON.stringify(['users', 'me'])]);
    });
    expect(await persist.findCachedUserId()).toBe('u1');
  });

  it('restores only the rows of the person given, never the ones of another person', async () => {
    const { persist, QueryClient } = load();
    const clientU1 = new QueryClient();
    const clientU2 = new QueryClient();
    persist.persistQueries(clientU1, 'u1');
    persist.persistQueries(clientU2, 'u2');
    clientU1.setQueryData(['events', 'active'], { who: 'u1' });
    clientU2.setQueryData(['events', 'active'], { who: 'u2' });
    await pause(50);

    const restored = new QueryClient();
    await persist.restoreQueries(restored, 'u1');

    expect(restored.getQueryData(['events', 'active'])).toEqual({ who: 'u1' });
    expect(restored.getQueryCache().getAll()).toHaveLength(1);
  });

  it('writes each row under the person who owns the session', async () => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    persist.persistQueries(client, 'u2');

    client.setQueryData(['apod', 'today'], { title: 'Nebulosa' });

    await eventually(async () => {
      expect((await rowsOf(db)).map((row) => row.user_id)).toEqual(['u2']);
    });
  });
});

describe('findCachedUserId (TG-793, criteri 5)', () => {
  it('returns the person of the users.me row', async () => {
    const { persist, QueryClient } = load();
    const client = new QueryClient();
    persist.persistQueries(client, 'u1');
    client.setQueryData(['users', 'me'], { id: 'u1', name: 'Ana' });
    client.setQueryData(['events', 'active'], { events: [] });

    await eventually(async () => {
      expect(await persist.findCachedUserId()).toBe('u1');
    });
  });

  it('returns null when the database has no rows', async () => {
    const { persist } = load();

    await expect(persist.findCachedUserId()).resolves.toBeNull();
  });
});

describe('wipe on logout (TG-793, criteri 6)', () => {
  it('after wipeOfflineDb, restore hydrates nothing and findCachedUserId is null', async () => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    persist.persistQueries(client, 'u1');
    client.setQueryData(['users', 'me'], { id: 'u1' });
    client.setQueryData(['events', 'active'], { events: [] });
    await eventually(async () => {
      expect(await rowsOf(db)).toHaveLength(2);
    });

    await db.wipeOfflineDb();

    const afterWipe = new QueryClient();
    await persist.restoreQueries(afterWipe, 'u1');
    expect(afterWipe.getQueryCache().getAll()).toHaveLength(0);
    await expect(persist.findCachedUserId()).resolves.toBeNull();
  });
});

describe('web without cross-origin isolation (TG-793, criteri 7)', () => {
  it('the three functions do not open the database and persist nothing', async () => {
    const { persist, sqlite, QueryClient } = load('web', undefined);
    const client = new QueryClient();

    const unsubscribe = persist.persistQueries(client, 'u1');
    client.setQueryData(['events', 'active'], { events: [] });
    client.setQueryData(['users', 'me'], { id: 'u1' });
    await pause(50);
    await persist.restoreQueries(new QueryClient(), 'u1');
    const cachedUserId = await persist.findCachedUserId();

    expect(typeof unsubscribe).toBe('function');
    expect(cachedUserId).toBeNull();
    expect(sqlite.openDatabaseAsync).not.toHaveBeenCalled();
  });
});

describe('queries that are not successful (TG-793, criteri 8)', () => {
  it.each([
    ['a failed fetch', () => Promise.reject(new Error('sense xarxa'))],
    ['a fetch without data', () => Promise.resolve(undefined)],
  ])('does not persist a query with %s', async (_label, queryFn) => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    persist.persistQueries(client, 'u1');

    await client
      .fetchQuery({ queryKey: ['events', 'active'], queryFn, retry: false })
      .catch(() => undefined);
    await client.fetchQuery({
      queryKey: ['apod', 'today'],
      queryFn: () => Promise.resolve({ title: 'Nebulosa' }),
    });

    await eventually(async () => {
      expect((await rowsOf(db)).map((row) => row.key)).toEqual([JSON.stringify(['apod', 'today'])]);
    });
    expect(client.getQueryState(['events', 'active'])?.status).toBe('error');
  });
});

describe('no data of a person for the next one (TG-66 criteri 7, review de la PR #271)', () => {
  it('writes nothing that arrives once the offline data has been wiped', async () => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    persist.persistQueries(client, 'u1');

    await db.wipeOfflineDb();
    client.setQueryData(['events', 'active'], [{ id: 'e1' }]);
    await pause(50);

    expect(await rowsOf(db)).toEqual([]);
    client.clear();
  });

  it('removes the rows of other persons when it starts to persist for one', async () => {
    const { persist, db, QueryClient } = load();
    const raw = await db.openOfflineDb();
    await raw.runAsync(
      "INSERT INTO query_cache (user_id, key, data, updated_at) VALUES ('u1', 'k', '{}', '2026-12-04T10:00:00.000Z')",
    );

    persist.persistQueries(new QueryClient(), 'u2');

    await eventually(async () => expect(await rowsOf(db)).toEqual([]));
  });

  it('does not restore the cache of one person into the session of another', async () => {
    const { persist, db, QueryClient } = load();
    const previous = new QueryClient();
    const stop = persist.persistQueries(previous, 'u1');
    previous.setQueryData(['events', 'active'], [{ id: 'e1' }]);
    await eventually(async () => expect(await rowsOf(db)).toHaveLength(1));
    stop();
    const next = new QueryClient();
    next.setQueryData(['users', 'me'], { id: 'u2' });

    await persist.restoreQueries(next, 'u1');

    expect(next.getQueryData(['events', 'active'])).toBeUndefined();
    previous.clear();
    next.clear();
  });
});

describe('the mutations (TG-66, review de la PR #271)', () => {
  it('are never stored, not even the paused ones', async () => {
    const { persist, db, QueryClient } = load();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { onlineManager } = require('@tanstack/react-query') as RqModule;
    const client = new QueryClient();
    onlineManager.setOnline(false);
    const mutation = client
      .getMutationCache()
      .build(client, { mutationFn: async () => 'sent', gcTime: Infinity });
    void mutation.execute({ text: 'private' });
    await eventually(() => expect(mutation.state.isPaused).toBe(true));
    persist.persistQueries(client, 'u1');

    client.setQueryData(['events', 'active'], [{ id: 'e1' }]);

    await eventually(async () => expect(await rowsOf(db)).toHaveLength(1));
    const [row] = await rowsOf(db);
    expect(JSON.parse(row!.data).mutations).toEqual([]);
    client.clear();
    onlineManager.setOnline(true);
  });
});

describe('evictRestored (TG-66 criteri 7, review de la PR #271)', () => {
  it('empties the persisted queries but keeps users.me and what is not persisted', () => {
    const { persist, QueryClient } = load();
    const client = new QueryClient();
    client.setQueryData(['users', 'me'], { id: 'u2' });
    client.setQueryData(['outings', 'list'], ['of u1']);
    client.setQueryData(['chat', 'messages', 'r1'], ['of u1']);
    client.setQueryData(['quiz', 'today'], 'not persisted');

    persist.evictRestored(client);

    expect(client.getQueryData(['users', 'me'])).toEqual({ id: 'u2' });
    expect(client.getQueryData(['outings', 'list'])).toBeUndefined();
    expect(client.getQueryData(['chat', 'messages', 'r1'])).toBeUndefined();
    expect(client.getQueryData(['quiz', 'today'])).toBe('not persisted');
  });
});

describe('the follows (TG-62)', () => {
  it('persists the ids and the counters, and restores them after a restart with their time', async () => {
    const { persist, db, QueryClient } = load();
    const updatedAt = Date.parse('2026-12-09T10:00:00.000Z');
    const before = new QueryClient();
    persist.persistQueries(before, 'u1');

    before.setQueryData(['follows', 'me', 'ids'], ['u2', 'u3'], { updatedAt });
    before.setQueryData(['follows', 'me', 'counts'], { followers: 5, following: 2 }, { updatedAt });

    await eventually(async () => {
      expect((await rowsOf(db)).map((row) => row.key)).toEqual([
        JSON.stringify(['follows', 'me', 'counts']),
        JSON.stringify(['follows', 'me', 'ids']),
      ]);
    });
    const after = new QueryClient();
    await persist.restoreQueries(after, 'u1');
    expect(after.getQueryData(['follows', 'me', 'ids'])).toEqual(['u2', 'u3']);
    expect(after.getQueryData(['follows', 'me', 'counts'])).toEqual({ followers: 5, following: 2 });
    expect(after.getQueryState(['follows', 'me', 'ids'])?.dataUpdatedAt).toBe(updatedAt);
  });

  it('also stores the ids loaded BEFORE the persistence subscribed (TG-793), and never a public profile', async () => {
    const { persist, db, QueryClient } = load();
    const client = new QueryClient();
    client.setQueryData(['follows', 'me', 'ids'], ['u2']);
    client.setQueryData(['profile', 'public', 'u2'], { id: 'u2' });

    persist.persistQueries(client, 'u1');

    await eventually(async () => {
      expect((await rowsOf(db)).map((row) => row.key)).toEqual([
        JSON.stringify(['follows', 'me', 'ids']),
      ]);
    });
  });

  it('keeps them in memory without a screen watching them (gcTime Infinity)', () => {
    load();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { queryClient } = require('../api/queryClient') as typeof import('../api/queryClient');

    expect(queryClient.getQueryDefaults(['follows', 'me', 'ids']).gcTime).toBe(Infinity);
    expect(queryClient.getQueryDefaults(['follows', 'me', 'counts']).gcTime).toBe(Infinity);
    expect(queryClient.getQueryDefaults(['profile', 'public', 'u2']).gcTime).toBeUndefined();
  });
});
