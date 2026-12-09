// The persisted query cache of the offline mode (TG-66 PR 5a, TG-793): the answers of the
// whitelisted queries go to the `query_cache` table of the offline database, per person, and are
// hydrated back into the client after a restart. Only the successful answers are stored; the
// rows of a person are removed with the rest of the offline data on logout (wipeOfflineDb).
import {
  dehydrate,
  hydrate,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';

import { isOfflineStoragePersistent, onOfflineWipe, openOfflineDb } from './db';

/** The queries that survive a restart: a prefix of the key is enough (TanStack partialMatchKey). */
export const PERSISTED_PREFIXES: ReadonlyArray<readonly unknown[]> = [
  ['events', 'active'],
  ['events', 'upcoming'],
  ['events', 'search'],
  ['outings', 'list'],
  ['outings', 'detail'],
  ['chat', 'messages'],
  ['chat', 'room'],
  ['direct-chat', 'messages'],
  ['apod', 'today'],
  ['profile', 'me'],
  ['achievements', 'me'],
  ['users', 'me'],
  ['follows', 'me'],
  ['events', 'subscriptions'],
  ['chat', 'rooms'],
  ['direct-chat', 'conversations'],
];

const USER_KEY = JSON.stringify(['users', 'me']);

/** A search near the device carries its position in the key: it is not written to disk. */
function hasPosition([scope, kind, filters]: QueryKey): boolean {
  return (
    scope === 'events' &&
    kind === 'search' &&
    Boolean((filters as { near?: unknown } | undefined)?.near)
  );
}

export function isPersistedQuery(queryKey: QueryKey): boolean {
  if (hasPosition(queryKey)) return false;
  return PERSISTED_PREFIXES.some(
    (prefix) =>
      queryKey.length >= prefix.length &&
      prefix.every((segment, index) => JSON.stringify(segment) === JSON.stringify(queryKey[index])),
  );
}

/** Writes the answer of one query of the whitelist to the database of the person. */
function store(
  queryClient: QueryClient,
  userId: string,
  query: Query,
  isWiped: () => boolean,
): void {
  if (!isPersistedQuery(query.queryKey)) return;
  const data = JSON.stringify(
    dehydrate(queryClient, {
      shouldDehydrateQuery: (q) => q.queryHash === query.queryHash,
      // The paused mutations would go in by default: what waits to be sent lives in the outbox.
      shouldDehydrateMutation: () => false,
    }),
  );
  const updatedAt = new Date(query.state.dataUpdatedAt).toISOString();
  void openOfflineDb()
    .then(async (db) => {
      // Checked right before writing: nothing is written after the wipe of a logout.
      if (isWiped()) return;
      await db.runAsync(
        'INSERT OR REPLACE INTO query_cache (user_id, key, data, updated_at) VALUES (?, ?, ?, ?)',
        [userId, JSON.stringify(query.queryKey), data, updatedAt],
      );
    })
    .catch(() => undefined);
}

/**
 * Writes every successful answer of the whitelist to the database of the person, starting with the
 * ones already loaded: `users.me` always is, as the person is only known once it answered. The rows
 * of anybody else are removed first, and a wipe of the offline data ends the writes. Returns how to
 * stop. Without persistent storage (web without cross-origin isolation) it does nothing.
 */
export function persistQueries(queryClient: QueryClient, userId: string): () => void {
  if (!isOfflineStoragePersistent()) return () => undefined;
  let wiped = false;
  const isWiped = () => wiped;
  const stopListening = onOfflineWipe(() => {
    wiped = true;
  });
  void openOfflineDb()
    .then((db) => db.runAsync('DELETE FROM query_cache WHERE user_id <> ?', [userId]))
    .catch(() => undefined);
  const cache = queryClient.getQueryCache();
  for (const query of cache.getAll()) {
    if (query.state.status === 'success') store(queryClient, userId, query, isWiped);
  }
  const unsubscribe = cache.subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    store(queryClient, userId, event.query, isWiped);
  });
  return () => {
    unsubscribe();
    stopListening();
  };
}

/** Hydrates into the client the cached answers of the person, with the time they were stored. */
export async function restoreQueries(queryClient: QueryClient, userId: string): Promise<void> {
  if (!isOfflineStoragePersistent()) return;
  const db = await openOfflineDb();
  const rows = await db.getAllAsync<{ data: string }>(
    'SELECT data FROM query_cache WHERE user_id = ?',
    [userId],
  );
  // The session may have answered meanwhile with somebody else: then nothing is restored.
  const me = queryClient.getQueryData<{ id?: string }>(['users', 'me']);
  if (me && me.id !== userId) return;
  for (const row of rows) hydrate(queryClient, JSON.parse(row.data));
}

/**
 * Empties the persisted queries held in memory, except `users.me`: they were restored from the
 * database for a person other than the one of the session (a session that ended without a wipe).
 * The active ones are read again.
 */
export function evictRestored(queryClient: QueryClient): void {
  void queryClient.resetQueries({
    predicate: (query) =>
      isPersistedQuery(query.queryKey) && JSON.stringify(query.queryKey) !== USER_KEY,
  });
}

/** The person whose answer to `users.me` is cached, for the first screen of a cold start. */
export async function findCachedUserId(): Promise<string | null> {
  if (!isOfflineStoragePersistent()) return null;
  const db = await openOfflineDb();
  const row = await db.getFirstAsync<{ user_id: string }>(
    'SELECT user_id FROM query_cache WHERE key = ? LIMIT 1',
    [USER_KEY],
  );
  return row?.user_id ?? null;
}
