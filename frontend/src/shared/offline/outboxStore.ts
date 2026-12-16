// Where the outbox keeps its operations: SQLite, or memory on the web without cross-origin
// isolation (memoryOutboxStore.ts). Every method works on the rows of one person only.
import { openOfflineDb } from './db';

export type OutboxStatus = 'pending' | 'sending' | 'failed';

export interface OutboxEntry {
  id: number;
  userId: string;
  /** What to do, e.g. `outing.create`; it picks the executor. */
  kind: string;
  /** The resource the operation applies to, to merge it with a pending create. */
  resourceKey: string | null;
  payload: Record<string, unknown>;
  /** `client_id` or `client_message_id`: the server deduplicates with it. */
  idempotencyKey: string | null;
  /** When the person did it, on the device (ISO): the server applies last-write-wins with it. */
  clientUpdatedAt: string;
  status: OutboxStatus;
  errorCode: string | null;
  attempts: number;
  createdAt: string;
}

export type NewOutboxEntry = Omit<OutboxEntry, 'id'>;

export interface OutboxStore {
  insert(entry: NewOutboxEntry): Promise<OutboxEntry>;
  get(userId: string, id: number): Promise<OutboxEntry | null>;
  /** The pending create of the resource that was never tried: an edit or a delete merges into it. */
  untriedCreate(userId: string, resourceKey: string): Promise<OutboxEntry | null>;
  /** The oldest pending operation (FIFO). */
  nextPending(userId: string, skipKinds?: string[]): Promise<OutboxEntry | null>;
  /** Stores the status, the error code and the attempts of the entry; never its payload. */
  save(entry: OutboxEntry): Promise<void>;
  /** Replaces the payload of a create only if it is still pending and never tried. */
  merge(userId: string, id: number, payload: Record<string, unknown>): Promise<boolean>;
  /** Removes a create only if it is still pending and never tried. */
  removeUntried(userId: string, id: number): Promise<boolean>;
  /** Removes the operations of the kind over the resource that are pending and never tried. */
  removeUntriedOfKind(userId: string, resourceKey: string, kind: string): Promise<void>;
  remove(userId: string, id: number): Promise<void>;
  /** Removes every operation over the resource. */
  removeResource(userId: string, resourceKey: string): Promise<void>;
  /** The operations of the person over the resource and of the kind, the oldest first (TG-792). */
  listByResource(userId: string, resourceKey: string, kind: string): Promise<OutboxEntry[]>;
  /** Every operation of the person, the oldest first (TG-66). */
  list(userId: string): Promise<OutboxEntry[]>;
  /** The pending and sending operations of the person of the kinds, the oldest first. */
  listWaiting(userId: string, kinds: string[]): Promise<OutboxEntry[]>;
  /** Puts back to pending the operations of the person left in sending (TG-792). */
  resetSending(userId: string): Promise<void>;
}

interface Row {
  id: number;
  user_id: string;
  kind: string;
  resource_key: string | null;
  payload: string;
  idempotency_key: string | null;
  client_updated_at: string;
  status: OutboxStatus;
  error_code: string | null;
  attempts: number;
  created_at: string;
}

function toEntry(row: Row): OutboxEntry {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    resourceKey: row.resource_key,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    idempotencyKey: row.idempotency_key,
    clientUpdatedAt: row.client_updated_at,
    status: row.status,
    errorCode: row.error_code,
    attempts: row.attempts,
    createdAt: row.created_at,
  };
}

async function first(sql: string, params: (string | number)[]): Promise<OutboxEntry | null> {
  const db = await openOfflineDb();
  const row = await db.getFirstAsync<Row>(sql, params);
  return row ? toEntry(row) : null;
}

export const sqliteOutboxStore: OutboxStore = {
  async insert(entry) {
    const db = await openOfflineDb();
    const { lastInsertRowId } = await db.runAsync(
      `INSERT INTO outbox (user_id, kind, resource_key, payload, idempotency_key,
         client_updated_at, status, error_code, attempts, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.userId,
        entry.kind,
        entry.resourceKey,
        JSON.stringify(entry.payload),
        entry.idempotencyKey,
        entry.clientUpdatedAt,
        entry.status,
        entry.errorCode,
        entry.attempts,
        entry.createdAt,
      ],
    );
    return { ...entry, id: lastInsertRowId };
  },

  get: (userId, id) => first('SELECT * FROM outbox WHERE user_id = ? AND id = ?', [userId, id]),

  untriedCreate: (userId, resourceKey) =>
    first(
      `SELECT * FROM outbox WHERE user_id = ? AND resource_key = ? AND kind LIKE '%.create'
         AND status = 'pending' AND attempts = 0`,
      [userId, resourceKey],
    ),

  nextPending: (userId, skipKinds = []) =>
    first(
      // Only placeholders go into the SQL: the kinds are parameters (ADR-0024).
      `SELECT * FROM outbox WHERE user_id = ? AND status = 'pending'
         AND kind NOT IN (${skipKinds.map(() => '?').join(', ')}) ORDER BY id LIMIT 1`,
      [userId, ...skipKinds],
    ),

  async save(entry) {
    const db = await openOfflineDb();
    await db.runAsync(
      'UPDATE outbox SET status = ?, error_code = ?, attempts = ? WHERE user_id = ? AND id = ?',
      [entry.status, entry.errorCode, entry.attempts, entry.userId, entry.id],
    );
  },

  async merge(userId, id, payload) {
    const db = await openOfflineDb();
    const { changes } = await db.runAsync(
      `UPDATE outbox SET payload = ?
       WHERE user_id = ? AND id = ? AND status = 'pending' AND attempts = 0`,
      [JSON.stringify(payload), userId, id],
    );
    return changes > 0;
  },

  async removeUntried(userId, id) {
    const db = await openOfflineDb();
    const { changes } = await db.runAsync(
      "DELETE FROM outbox WHERE user_id = ? AND id = ? AND status = 'pending' AND attempts = 0",
      [userId, id],
    );
    return changes > 0;
  },

  async removeUntriedOfKind(userId, resourceKey, kind) {
    const db = await openOfflineDb();
    await db.runAsync(
      `DELETE FROM outbox WHERE user_id = ? AND resource_key = ? AND kind = ?
         AND status = 'pending' AND attempts = 0`,
      [userId, resourceKey, kind],
    );
  },

  async remove(userId, id) {
    const db = await openOfflineDb();
    await db.runAsync('DELETE FROM outbox WHERE user_id = ? AND id = ?', [userId, id]);
  },

  async removeResource(userId, resourceKey) {
    const db = await openOfflineDb();
    await db.runAsync('DELETE FROM outbox WHERE user_id = ? AND resource_key = ?', [
      userId,
      resourceKey,
    ]);
  },

  async listByResource(userId, resourceKey, kind) {
    const db = await openOfflineDb();
    const rows = await db.getAllAsync<Row>(
      'SELECT * FROM outbox WHERE user_id = ? AND resource_key = ? AND kind = ? ORDER BY id',
      [userId, resourceKey, kind],
    );
    return rows.map(toEntry);
  },

  async list(userId) {
    const db = await openOfflineDb();
    const rows = await db.getAllAsync<Row>('SELECT * FROM outbox WHERE user_id = ? ORDER BY id', [
      userId,
    ]);
    return rows.map(toEntry);
  },

  async listWaiting(userId, kinds) {
    if (kinds.length === 0) return [];
    const db = await openOfflineDb();
    const marks = kinds.map(() => '?').join(', ');
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM outbox WHERE user_id = ? AND status IN ('pending', 'sending') AND kind IN (${marks}) ORDER BY id`,
      [userId, ...kinds],
    );
    return rows.map(toEntry);
  },

  async resetSending(userId) {
    const db = await openOfflineDb();
    await db.runAsync(
      "UPDATE outbox SET status = 'pending' WHERE user_id = ? AND status = 'sending'",
      [userId],
    );
  },
};
