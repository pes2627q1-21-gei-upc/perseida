// The local SQLite database of the offline mode (TG-66, ADR-0011): the outbox of the writes made
// without connection and, from PR 5 on, the persisted query cache. Every query is parametrised
// (ADR-0024) and every read or write of the app filters by the person of the session.
// On the web without cross-origin isolation (Safari) SQLite cannot persist: it is never opened
// and the outbox lives in memory.
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { logOfflineError } from './logOfflineError';
import { clearMemoryOutbox } from './memoryOutboxStore';
import { clearOfflineOwner } from './offlineOwner';
import { clearWipePending, isWipePending, markWipePending } from './wipeMarker';

const DB_NAME = 'perseida-offline.db';

const MIGRATION_V1 = `
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  resource_key TEXT,
  payload TEXT NOT NULL,
  idempotency_key TEXT,
  client_updated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS query_cache (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
PRAGMA user_version = 1;
`;

let opening: Promise<SQLiteDatabase> | null = null;
/** The pending wipe, also in memory: the marker may not have been written. */
let wipePending = false;

/** Whether the offline data survives a restart: not on the web without cross-origin isolation. */
export function isOfflineStoragePersistent(): boolean {
  return (
    Platform.OS !== 'web' ||
    (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true
  );
}

/** Both tables or neither. */
async function deleteAll(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM outbox');
    await db.execAsync('DELETE FROM query_cache');
  });
}

async function open(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(DB_NAME);
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  // IF NOT EXISTS: a migration cut short is completed on the next start.
  if ((version?.user_version ?? 0) < 1) await db.execAsync(MIGRATION_V1);
  // A wipe left pending comes first; while it fails nobody gets the database.
  // Not being able to read the marker counts as a failure too: it is read again next time.
  if (wipePending || (await isWipePending())) {
    await deleteAll(db);
    wipePending = false;
    await clearWipePending().catch((error: unknown) =>
      logOfflineError('OFFLINE_WIPE_CLEAR_FAILED', error),
    );
  }
  // A send cut short when the app closed never got its answer: it goes out again, as tried (it
  // may have reached the server, so nothing merges into it).
  await db.runAsync('UPDATE outbox SET status = ?, attempts = MAX(attempts, 1) WHERE status = ?', [
    'pending',
    'sending',
  ]);
  return db;
}

/** The database, opened and migrated only once; after a failure the next call tries again. */
export function openOfflineDb(): Promise<SQLiteDatabase> {
  opening ??= open().catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

type WipeListener = () => void;
const wipeListeners = new Set<WipeListener>();

/** Tells the listener when the offline data is wiped: the outbox abandons what it was sending (TG-792). */
export function onOfflineWipe(listener: WipeListener): () => void {
  wipeListeners.add(listener);
  return () => {
    wipeListeners.delete(listener);
  };
}

let wiping: Promise<void> | null = null;

/**
 * Deletes the offline data of every person (logout or INVALID_SESSION, criteri 7). A wipe asked
 * for while one runs is that same one: two transactions at once would both fail.
 */
export function wipeOfflineDb(): Promise<void> {
  wiping ??= wipe().finally(() => {
    wiping = null;
  });
  return wiping;
}

async function wipe(): Promise<void> {
  wipeListeners.forEach((listener) => listener());
  // The owner goes first: if the wipe is cut short, the next sign-in finds no owner and wipes.
  await clearOfflineOwner().catch((error: unknown) =>
    logOfflineError('OFFLINE_OWNER_CLEAR_FAILED', error),
  );
  if (!isOfflineStoragePersistent()) {
    clearMemoryOutbox();
    return;
  }
  wipePending = true;
  await markWipePending().catch((error: unknown) =>
    logOfflineError('OFFLINE_WIPE_MARK_FAILED', error),
  );
  try {
    await deleteAll(await openOfflineDb());
  } catch (error) {
    // The next use of the database opens it again, which does the pending wipe first.
    opening = null;
    throw error;
  }
  wipePending = false;
  await clearWipePending().catch((error: unknown) =>
    logOfflineError('OFFLINE_WIPE_CLEAR_FAILED', error),
  );
}
