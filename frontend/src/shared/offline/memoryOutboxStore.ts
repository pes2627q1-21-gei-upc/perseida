// The outbox in memory, on the web without cross-origin isolation (Safari), where SQLite cannot
// persist: the same behaviour as sqliteOutboxStore, lost when the page closes.
import type { OutboxEntry, OutboxStore } from './outboxStore';

let entries: OutboxEntry[] = [];
let lastId = 0;

const find = (userId: string, id: number) =>
  entries.find((entry) => entry.userId === userId && entry.id === id);

const isUntried = (entry: OutboxEntry | undefined): entry is OutboxEntry =>
  entry?.status === 'pending' && entry.attempts === 0;

export const memoryOutboxStore: OutboxStore = {
  async insert(entry) {
    lastId += 1;
    // Its own copy of the payload, as SQLite keeps it: a later change of the caller does not reach it.
    const stored = { ...entry, payload: { ...entry.payload }, id: lastId };
    entries.push(stored);
    return { ...stored };
  },

  async get(userId, id) {
    const entry = find(userId, id);
    return entry ? { ...entry } : null;
  },

  async untriedCreate(userId, resourceKey) {
    const entry = entries.find(
      (candidate) =>
        candidate.userId === userId &&
        candidate.resourceKey === resourceKey &&
        candidate.kind.endsWith('.create') &&
        candidate.status === 'pending' &&
        candidate.attempts === 0,
    );
    return entry ? { ...entry } : null;
  },

  async nextPending(userId, skipKinds = []) {
    const entry = entries.find(
      (candidate) =>
        candidate.userId === userId &&
        candidate.status === 'pending' &&
        !skipKinds.includes(candidate.kind),
    );
    return entry ? { ...entry } : null;
  },

  async save(entry) {
    const stored = find(entry.userId, entry.id);
    if (!stored) return;
    stored.status = entry.status;
    stored.errorCode = entry.errorCode;
    stored.attempts = entry.attempts;
  },

  async merge(userId, id, payload) {
    const stored = find(userId, id);
    if (!isUntried(stored)) return false;
    stored.payload = { ...payload };
    return true;
  },

  async removeUntried(userId, id) {
    if (!isUntried(find(userId, id))) return false;
    await memoryOutboxStore.remove(userId, id);
    return true;
  },

  async removeUntriedOfKind(userId, resourceKey, kind) {
    entries = entries.filter(
      (entry) =>
        !(
          entry.userId === userId &&
          entry.resourceKey === resourceKey &&
          entry.kind === kind &&
          isUntried(entry)
        ),
    );
  },

  async remove(userId, id) {
    entries = entries.filter((entry) => !(entry.userId === userId && entry.id === id));
  },

  async removeResource(userId, resourceKey) {
    entries = entries.filter(
      (entry) => !(entry.userId === userId && entry.resourceKey === resourceKey),
    );
  },

  async listWaiting(userId, kinds) {
    return entries
      .filter(
        (entry) =>
          entry.userId === userId && entry.status !== 'failed' && kinds.includes(entry.kind),
      )
      .map((entry) => ({ ...entry, payload: { ...entry.payload } }));
  },

  async listByResource(userId, resourceKey, kind) {
    // The entries are kept in the order they were stored: the oldest first, as SQLite lists them.
    return entries
      .filter(
        (entry) =>
          entry.userId === userId && entry.resourceKey === resourceKey && entry.kind === kind,
      )
      .map((entry) => ({ ...entry, payload: { ...entry.payload } }));
  },

  async list(userId) {
    return entries
      .filter((entry) => entry.userId === userId)
      .map((entry) => ({ ...entry, payload: { ...entry.payload } }));
  },

  async resetSending(userId) {
    entries.forEach((entry) => {
      if (entry.userId === userId && entry.status === 'sending') entry.status = 'pending';
    });
  },
};

/** Deletes every operation, of every person (wipeOfflineDb). */
export function clearMemoryOutbox(): void {
  entries = [];
}
