/**
 * TG-66 #789 (criteris 2 i 7): the local SQLite database of the offline mode. expo-sqlite runs on
 * the SQLite of Node (`__mocks__/expo-sqlite.js`), so the schema is checked against a real engine.
 */
import type * as SQLite from 'expo-sqlite';

// The marker of a wipe still to be done lives in the keychain: a map stands in for it.
const mockKeychain = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockKeychain.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockKeychain.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockKeychain.delete(key)),
}));

type DbModule = typeof import('./db');
type SQLiteMock = { openDatabaseAsync: jest.MockedFunction<typeof SQLite.openDatabaseAsync> };

const DB_NAME = 'perseida-offline.db';

interface Loaded {
  db: DbModule;
  sqlite: SQLiteMock;
}

/** Fresh modules (the database is memoised) on the platform of the test. */
function load(os: 'ios' | 'android' | 'web' = 'ios', crossOriginIsolated?: boolean): Loaded {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = os;
  (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated = crossOriginIsolated;
  return {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    db: require('./db') as DbModule,
    sqlite: jest.requireMock('expo-sqlite') as SQLiteMock,
  };
}

/** The same database the code opens, to look inside it. */
async function rawDb(sqlite: SQLiteMock): Promise<SQLite.SQLiteDatabase> {
  return sqlite.openDatabaseAsync(DB_NAME);
}

afterEach(() => {
  mockKeychain.clear();
  delete (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
});

describe('openOfflineDb (TG-66 #789)', () => {
  it('opens perseida-offline.db only once, also with calls at the same time', async () => {
    const { db, sqlite } = load();

    await Promise.all([db.openOfflineDb(), db.openOfflineDb()]);
    await db.openOfflineDb();

    expect(sqlite.openDatabaseAsync).toHaveBeenCalledTimes(1);
    expect(sqlite.openDatabaseAsync).toHaveBeenCalledWith(DB_NAME);
  });

  it('migrates to version 1 with PRAGMA user_version', async () => {
    const { db, sqlite } = load();

    await db.openOfflineDb();

    const raw = await rawDb(sqlite);
    expect(await raw.getFirstAsync('PRAGMA user_version')).toEqual({ user_version: 1 });
  });

  it('creates the outbox with the columns of the contract and an AUTOINCREMENT id (FIFO order)', async () => {
    const { db, sqlite } = load();

    await db.openOfflineDb();

    const raw = await rawDb(sqlite);
    const columns = await raw.getAllAsync<{ name: string; notnull: number; pk: number }>(
      'PRAGMA table_info(outbox)',
    );
    expect(columns.map((column) => column.name).sort()).toEqual(
      [
        'attempts',
        'client_updated_at',
        'created_at',
        'error_code',
        'id',
        'idempotency_key',
        'kind',
        'payload',
        'resource_key',
        'status',
        'user_id',
      ].sort(),
    );
    const required = columns.filter((column) => column.notnull === 1).map((column) => column.name);
    expect(required.sort()).toEqual(
      [
        'attempts',
        'client_updated_at',
        'created_at',
        'kind',
        'payload',
        'status',
        'user_id',
      ].sort(),
    );
    expect(columns.find((column) => column.pk === 1)?.name).toBe('id');
    const table = await raw.getFirstAsync<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'outbox'",
    );
    expect(table?.sql).toMatch(/AUTOINCREMENT/i);
  });

  it('starts every operation with zero attempts', async () => {
    const { db, sqlite } = load();
    await db.openOfflineDb();
    const raw = await rawDb(sqlite);

    await raw.runAsync(
      `INSERT INTO outbox (user_id, kind, payload, client_updated_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'u1',
        'outing.create',
        '{}',
        '2026-12-04T10:00:00.000Z',
        'pending',
        '2026-12-04T10:00:00.000Z',
      ],
    );

    expect(await raw.getFirstAsync('SELECT attempts FROM outbox')).toEqual({ attempts: 0 });
  });

  it('creates query_cache with (user_id, key) as the primary key', async () => {
    const { db, sqlite } = load();

    await db.openOfflineDb();

    const raw = await rawDb(sqlite);
    const columns = await raw.getAllAsync<{ name: string; pk: number }>(
      'PRAGMA table_info(query_cache)',
    );
    expect(columns.map((column) => column.name).sort()).toEqual(
      ['data', 'key', 'updated_at', 'user_id'].sort(),
    );
    const primaryKey = columns
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => column.name);
    expect(primaryKey).toEqual(['user_id', 'key']);
  });

  it('does not migrate again a database that is already at version 1', async () => {
    const { db, sqlite } = load();
    const raw = await rawDb(sqlite);
    await raw.execAsync(
      `CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
         kind TEXT NOT NULL, resource_key TEXT, payload TEXT NOT NULL, idempotency_key TEXT,
         client_updated_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT,
         attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
       CREATE TABLE query_cache (user_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL,
         updated_at TEXT NOT NULL, PRIMARY KEY (user_id, key));
       INSERT INTO outbox (user_id, kind, payload, client_updated_at, status, created_at)
         VALUES ('u1', 'outing.create', '{}', '2026-12-04T10:00:00.000Z', 'pending',
           '2026-12-04T10:00:00.000Z');
       PRAGMA user_version = 1;`,
    );

    await db.openOfflineDb();

    expect(await raw.getAllAsync('SELECT user_id FROM outbox')).toEqual([{ user_id: 'u1' }]);
  });
});

describe('opening and migrating safely (TG-66, revisió 5)', () => {
  const OUTBOX_V1 = `CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
    kind TEXT NOT NULL, resource_key TEXT, payload TEXT NOT NULL, idempotency_key TEXT,
    client_updated_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT,
    attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`;
  const QUERY_CACHE_V1 = `CREATE TABLE query_cache (user_id TEXT NOT NULL, key TEXT NOT NULL,
    data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, key));`;

  it('opens a database left half migrated (outbox created, still at version 0)', async () => {
    const { db, sqlite } = load();
    const raw = await rawDb(sqlite);
    await raw.execAsync(OUTBOX_V1);

    await expect(db.openOfflineDb()).resolves.toBeDefined();

    expect(await raw.getFirstAsync('PRAGMA user_version')).toEqual({ user_version: 1 });
    const tables = await raw.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('outbox', 'query_cache') ORDER BY name",
    );
    expect(tables.map((table) => table.name)).toEqual(['outbox', 'query_cache']);
  });

  it('does not migrate down a database of a later version', async () => {
    const { db, sqlite } = load();
    const raw = await rawDb(sqlite);
    await raw.execAsync(`${OUTBOX_V1} ${QUERY_CACHE_V1} PRAGMA user_version = 2;`);

    await expect(db.openOfflineDb()).resolves.toBeDefined();

    expect(await raw.getFirstAsync('PRAGMA user_version')).toEqual({ user_version: 2 });
  });

  it('tries to open again after a failure, so a transient error does not leave it unusable', async () => {
    const { db, sqlite } = load();
    sqlite.openDatabaseAsync.mockRejectedValueOnce(new Error('database is locked'));

    await expect(db.openOfflineDb()).rejects.toThrow('database is locked');
    await expect(db.openOfflineDb()).resolves.toBeDefined();

    expect(sqlite.openDatabaseAsync).toHaveBeenCalledTimes(2);
  });
});

describe('recovery of an interrupted send (TG-66 #789)', () => {
  it('puts back to pending an operation left as sending when the app closed mid-send', async () => {
    const { db, sqlite } = load();
    const raw = await rawDb(sqlite);
    await raw.execAsync(
      `CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
         kind TEXT NOT NULL, resource_key TEXT, payload TEXT NOT NULL, idempotency_key TEXT,
         client_updated_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT,
         attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
       CREATE TABLE query_cache (user_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL,
         updated_at TEXT NOT NULL, PRIMARY KEY (user_id, key));
       PRAGMA user_version = 1;`,
    );
    for (const [status, errorCode] of [
      ['sending', null],
      ['pending', null],
      ['failed', 'OUTING_NOT_FOUND'],
    ]) {
      await raw.runAsync(
        `INSERT INTO outbox (user_id, kind, payload, client_updated_at, status, error_code, created_at)
         VALUES ('u1', 'outing.create', '{}', '2026-12-04T10:00:00.000Z', ?, ?, '2026-12-04T10:00:00.000Z')`,
        [status, errorCode],
      );
    }

    await db.openOfflineDb();

    expect(await raw.getAllAsync('SELECT status, error_code FROM outbox ORDER BY id')).toEqual([
      { status: 'pending', error_code: null },
      { status: 'pending', error_code: null },
      { status: 'failed', error_code: 'OUTING_NOT_FOUND' },
    ]);
  });
});

describe('wipeOfflineDb (TG-66 #789, criteri 7)', () => {
  it('deletes every row of the outbox and of the query cache, of every person', async () => {
    const { db, sqlite } = load();
    await db.openOfflineDb();
    const raw = await rawDb(sqlite);
    for (const userId of ['u1', 'u2']) {
      await raw.runAsync(
        `INSERT INTO outbox (user_id, kind, payload, client_updated_at, status, created_at)
         VALUES (?, 'outing.create', '{}', '2026-12-04T10:00:00.000Z', 'pending', '2026-12-04T10:00:00.000Z')`,
        [userId],
      );
      await raw.runAsync(
        "INSERT INTO query_cache (user_id, key, data, updated_at) VALUES (?, 'k', '{}', '2026-12-04T10:00:00.000Z')",
        [userId],
      );
    }

    await db.wipeOfflineDb();

    expect(await raw.getFirstAsync('SELECT COUNT(*) AS n FROM outbox')).toEqual({ n: 0 });
    expect(await raw.getFirstAsync('SELECT COUNT(*) AS n FROM query_cache')).toEqual({ n: 0 });
  });

  it('leaves the tables in place, ready for the next session', async () => {
    const { db, sqlite } = load();
    await db.openOfflineDb();

    await db.wipeOfflineDb();

    const raw = await rawDb(sqlite);
    const tables = await raw.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('outbox', 'query_cache') ORDER BY name",
    );
    expect(tables.map((table) => table.name)).toEqual(['outbox', 'query_cache']);
  });

  it('forgets whose the offline data was (TG-66 criteri 7, review de la PR #271)', async () => {
    const { db } = load();
    mockKeychain.set('perseida.offlineOwner', 'sub-1');

    await db.wipeOfflineDb();

    expect(mockKeychain.has('perseida.offlineOwner')).toBe(false);
  });

  it('does not open SQLite on the web without cross-origin isolation', async () => {
    const { db, sqlite } = load('web', false);

    await expect(db.wipeOfflineDb()).resolves.toBeUndefined();

    expect(sqlite.openDatabaseAsync).not.toHaveBeenCalled();
  });
});

describe('two wipes at the same time (TG-66, review de la PR #239)', () => {
  it('both succeed: a logout and a 401 do not collide', async () => {
    const { db } = load();
    await db.openOfflineDb();

    await expect(Promise.all([db.wipeOfflineDb(), db.wipeOfflineDb()])).resolves.toBeDefined();
  });
});

describe('a wipe that fails (TG-66 criteri 7, review de la PR #239)', () => {
  const PENDING_KEY = 'perseida.offlineWipePending';
  const count = async (raw: SQLite.SQLiteDatabase, table: 'outbox' | 'query_cache') =>
    (await raw.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

  /** A database with a row in each table where deleting the query cache fails. */
  async function brokenWipe() {
    const loaded = load();
    await loaded.db.openOfflineDb();
    const raw = await rawDb(loaded.sqlite);
    await raw.runAsync(
      `INSERT INTO outbox (user_id, kind, payload, client_updated_at, status, created_at)
       VALUES ('u1', 'outing.create', '{}', '2026-12-04T10:00:00.000Z', 'pending', '2026-12-04T10:00:00.000Z')`,
    );
    await raw.runAsync(
      "INSERT INTO query_cache (user_id, key, data, updated_at) VALUES ('u1', 'k', '{}', '2026-12-04T10:00:00.000Z')",
    );
    await raw.execAsync(
      "CREATE TRIGGER broken BEFORE DELETE ON query_cache BEGIN SELECT RAISE(ABORT, 'busy'); END",
    );
    return { ...loaded, raw };
  }

  it('deletes both tables or neither', async () => {
    const { db, raw } = await brokenWipe();

    await expect(db.wipeOfflineDb()).rejects.toThrow('busy');

    expect(await count(raw, 'outbox')).toBe(1);
    expect(await count(raw, 'query_cache')).toBe(1);
  });

  it('is done again before the database is used, so the next person reads nothing', async () => {
    const { db, raw } = await brokenWipe();
    await expect(db.wipeOfflineDb()).rejects.toThrow('busy');
    expect(mockKeychain.get(PENDING_KEY)).toBe('1');
    await raw.execAsync('DROP TRIGGER broken');

    await db.openOfflineDb();

    expect(await count(raw, 'outbox')).toBe(0);
    expect(await count(raw, 'query_cache')).toBe(0);
    expect(mockKeychain.has(PENDING_KEY)).toBe(false);
  });

  it('keeps the database closed while the pending wipe still fails', async () => {
    const { db } = await brokenWipe();
    await expect(db.wipeOfflineDb()).rejects.toThrow('busy');

    await expect(db.openOfflineDb()).rejects.toThrow('busy');
  });

  /** The keychain the code under test uses (fresh modules: it has to be required after load). */
  const keychain = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('expo-secure-store') as {
      getItemAsync: jest.Mock;
      setItemAsync: jest.Mock;
    };

  it('keeps the database closed while it cannot tell whether a wipe is pending', async () => {
    const { db } = load();
    keychain().getItemAsync.mockRejectedValueOnce(new Error('keychain locked'));

    await expect(db.openOfflineDb()).rejects.toThrow('keychain locked');
    await expect(db.openOfflineDb()).resolves.toBeDefined();
  });

  it('is done again also when it could not be marked as pending', async () => {
    const { db, raw } = await brokenWipe();
    keychain().setItemAsync.mockRejectedValueOnce(new Error('keychain locked'));
    await expect(db.wipeOfflineDb()).rejects.toThrow('busy');
    expect(mockKeychain.has(PENDING_KEY)).toBe(false);
    await raw.execAsync('DROP TRIGGER broken');

    await db.openOfflineDb();

    expect(await count(raw, 'outbox')).toBe(0);
    expect(await count(raw, 'query_cache')).toBe(0);
  });

  it('leaves nothing pending after a wipe that works', async () => {
    const { db } = load();

    await db.wipeOfflineDb();

    expect(mockKeychain.has(PENDING_KEY)).toBe(false);
  });
});

describe('the errors swallowed on purpose leave a trace (TG-66, review de la PR #239)', () => {
  const keychain = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('expo-secure-store') as { setItemAsync: jest.Mock; deleteItemAsync: jest.Mock };
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    keychain().deleteItemAsync.mockImplementation(
      async (key: string) => void mockKeychain.delete(key),
    );
  });

  it('logs the marker that could not be written, as the wipe goes on', async () => {
    const { db } = load();
    keychain().setItemAsync.mockRejectedValueOnce(new Error('keychain locked'));

    await db.wipeOfflineDb();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_MARK_FAILED', 'keychain locked');
  });

  it('logs the marker that could not be cleared after a wipe that worked', async () => {
    const { db } = load();
    keychain().deleteItemAsync.mockImplementation(async (key: string) => {
      if (key === 'perseida.offlineWipePending') throw new Error('keychain locked');
      mockKeychain.delete(key);
    });

    await db.wipeOfflineDb();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_CLEAR_FAILED', 'keychain locked');
  });

  it('logs the owner that could not be forgotten, as the wipe goes on', async () => {
    const { db } = load();
    keychain().deleteItemAsync.mockImplementation(async (key: string) => {
      if (key === 'perseida.offlineOwner') throw new Error('keychain locked');
      mockKeychain.delete(key);
    });

    await db.wipeOfflineDb();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_OWNER_CLEAR_FAILED', 'keychain locked');
  });
});

describe('isOfflineStoragePersistent (TG-66 #789)', () => {
  it.each([
    ['ios', undefined, true],
    ['android', undefined, true],
    ['web', true, true],
    ['web', false, false],
    ['web', undefined, false],
  ] as const)('on %s with crossOriginIsolated=%s is %s', (os, isolated, expected) => {
    const { db } = load(os, isolated);

    expect(db.isOfflineStoragePersistent()).toBe(expected);
  });
});
