// The outbox of the offline mode (TG-66, ADR-0011): the writes made without connection wait here
// and go out in order (FIFO) when there is connection again. The features register one executor
// per kind of operation; the engine knows nothing about them.
import { onlineManager, type QueryKey } from '@tanstack/react-query';

import { queryClient } from '../api/queryClient';
import { isAppError } from '../errors';
import { jitter } from '../utils/backoff';
import { isOfflineStoragePersistent, onOfflineWipe } from './db';
import { logOfflineError } from './logOfflineError';
import { memoryOutboxStore } from './memoryOutboxStore';
import { type OutboxEntry, type OutboxStore, sqliteOutboxStore } from './outboxStore';

export type { OutboxEntry } from './outboxStore';

const STALE_WRITE = 'STALE_WRITE';
/** The socket may have stored the send whose answer was lost: its outcome is unknown (TG-792). */
const SEND_UNCERTAIN = 'SEND_UNCERTAIN';
/** An error that is not an AppError: the generic text of the catalogue. */
const INTERNAL_ERROR = 'INTERNAL_ERROR';
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 5 * 60 * 1000;

export interface OutboxOperation {
  kind: string;
  resourceKey: string | null;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
  /**
   * «The last one wins» (TG-62): the rows of the same kind and resource that were never tried are
   * replaced by this one. The ones already tried or on their way are kept and this goes behind.
   */
  supersede?: boolean;
}

export interface OutboxExecutor {
  /** Makes the request and resolves with the server's answer; throws an AppError when it fails. */
  send(entry: OutboxEntry): Promise<unknown>;
  /** The TanStack Query keys to invalidate once it succeeds. */
  invalidates(entry: OutboxEntry): QueryKey[];
  /** Puts in the cache the resource as it is now on the server, after a 409 STALE_WRITE. */
  onStale?(entry: OutboxEntry, current: unknown): void;
  /**
   * How many attempts a retryable failure gets before the operation is failed with its code
   * (TG-792: the chat, 3). Without it, a retryable failure keeps the operation pending for ever.
   */
  maxAttempts?: number;
  /**
   * Whether the connection can send now (TG-792). When it cannot, the operation stays pending,
   * without an attempt, and the drain goes on with the other kinds.
   */
  canSend?(): boolean;
}

export type OutboxEvent =
  | { type: 'changed' }
  | { type: 'stale'; entry: OutboxEntry; current: unknown }
  /** The send succeeded, with the server's answer; the operation is removed right after. */
  | { type: 'sent'; entry: OutboxEntry; ack: unknown }
  /** The operation is failed for good; `entry.errorCode` says why. */
  | { type: 'failed'; entry: OutboxEntry };

type Listener = (event: OutboxEvent) => void;

const store: OutboxStore = isOfflineStoragePersistent() ? sqliteOutboxStore : memoryOutboxStore;
const executors = new Map<string, OutboxExecutor>();
const listeners = new Set<Listener>();
let running: Promise<void> | null = null;
/** The enqueue in progress, or the last one: the next waits for it. */
let enqueuing: Promise<void> = Promise.resolve();
/** The person of a drain asked for while one runs: it runs again when it ends. */
let again: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
/** Bumped when a drain is abandoned: a run that started before does not touch the outbox again. */
let generation = 0;

/**
 * Abandons the drain in progress, if any (TG-792): a wipe of the offline data (logout) empties the
 * outbox, so what it was sending is not sent on, and a retry it had planned is cancelled.
 */
function abandon(): void {
  generation += 1;
  running = null;
  again = null;
  clearTimeout(retryTimer);
  retryTimer = undefined;
}
onOfflineWipe(abandon);

/** Tells every subscriber; one that throws does not stop the others nor the drain (TG-792). */
function emit(event: OutboxEvent = { type: 'changed' }): void {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // A broken subscriber is its own problem: the outbox goes on with what it was doing.
    }
  });
}

export function registerExecutor(kind: string, executor: OutboxExecutor): void {
  executors.set(kind, executor);
}

/** Tells the listener when the outbox changes or a write was stale; returns how to stop. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Stores an operation of the person, pending. Over a create never tried (it cannot exist on the
 * server yet) an edit merges into it and a delete removes them both. Returns the stored entry, or
 * null when nothing is left.
 */
export function enqueue(userId: string, operation: OutboxOperation): Promise<OutboxEntry | null> {
  // One at a time: the steps of an enqueue (remove the untried, look for a create, insert) are not
  // atomic in the store, so two at once would both read the same rows and leave two (TG-62).
  const turn = enqueuing.then(() => applyEnqueue(userId, operation));
  // The next one waits for this one to end, however it ends.
  enqueuing = turn.then(
    () => undefined,
    () => undefined,
  );
  return turn;
}

async function applyEnqueue(
  userId: string,
  operation: OutboxOperation,
): Promise<OutboxEntry | null> {
  const { kind, resourceKey, payload } = operation;
  if (operation.supersede && resourceKey !== null) {
    await store.removeUntriedOfKind(userId, resourceKey, kind);
  }
  const create =
    resourceKey !== null && !kind.endsWith('.create')
      ? await store.untriedCreate(userId, resourceKey)
      : null;
  // The merge is conditional: if the drain took the create meanwhile, the operation goes apart.
  let entry: OutboxEntry | null = null;
  if (create && kind.endsWith('.delete') && (await store.removeUntried(userId, create.id))) {
    await store.removeResource(userId, resourceKey!);
  } else if (create && !kind.endsWith('.delete')) {
    // The time of the edit stays out: a create has no last-write-wins and the API refuses it.
    const changes = { ...payload };
    delete changes.client_updated_at;
    entry = { ...create, payload: { ...create.payload, ...changes } };
    if (!(await store.merge(userId, create.id, entry.payload)))
      entry = await insert(userId, operation);
  } else {
    entry = await insert(userId, operation);
  }
  emit();
  return entry;
}

function insert(userId: string, operation: OutboxOperation): Promise<OutboxEntry> {
  const now = new Date().toISOString();
  return store.insert({
    userId,
    kind: operation.kind,
    resourceKey: operation.resourceKey,
    payload: operation.payload,
    idempotencyKey: operation.idempotencyKey ?? null,
    clientUpdatedAt: now,
    status: 'pending',
    errorCode: null,
    attempts: 0,
    createdAt: now,
  });
}

/**
 * Sends the next pending operation; false when the drain has to stop. A kind that has to wait goes
 * to `waiting`: none of its operations is sent in this drain, so they keep their order.
 */
async function sendNext(userId: string, waiting: Set<string>): Promise<boolean> {
  const next = await store.nextPending(userId, [...waiting]);
  if (!next) return false;
  const executor = executors.get(next.kind);
  if (!executor) {
    // Nobody can send it (e.g. a kind of another version): failed, so it does not block the rest.
    await fail(next, INTERNAL_ERROR, next.attempts);
    return true;
  }
  // Without connection it stays pending, with no attempt, until the next drain.
  if (executor.canSend?.() === false) {
    waiting.add(next.kind);
    return true;
  }
  await store.save({ ...next, status: 'sending' });
  // Read again: an edit may have been merged into it, or a delete removed it, since it was read.
  const entry = await store.get(userId, next.id);
  if (!entry) return true;
  emit();
  let carryOn: boolean | undefined;
  try {
    carryOn = await deliver(userId, entry, executor, waiting);
  } finally {
    // An outcome that could not be recorded: the operation goes out again later, as tried.
    if (carryOn === undefined) {
      await store.save({ ...entry, status: 'pending', attempts: Math.max(entry.attempts, 1) });
    }
  }
  emit();
  return carryOn;
}

async function deliver(
  userId: string,
  entry: OutboxEntry,
  executor: OutboxExecutor,
  waiting: Set<string>,
): Promise<boolean> {
  let ack: unknown;
  try {
    ack = await executor.send(entry);
  } catch (error) {
    return recordFailure(userId, entry, executor, error, waiting);
  }
  // Removed first: a subscriber that reads the store when it hears of the send does not find it.
  await store.remove(userId, entry.id);
  emit({ type: 'sent', entry, ack });
  refresh(entry, executor);
  return true;
}

/** Reads again what the operation changed. */
function refresh(entry: OutboxEntry, executor: OutboxExecutor): void {
  executor.invalidates(entry).forEach((queryKey) => {
    void queryClient.invalidateQueries({ queryKey });
  });
}

/** The operation is failed for good: it stays in the outbox with its code, and the subscribers know. */
async function fail(entry: OutboxEntry, errorCode: string, attempts: number): Promise<void> {
  const failed: OutboxEntry = { ...entry, status: 'failed', errorCode, attempts };
  await store.save(failed);
  emit({ type: 'failed', entry: failed });
}

/** Records why the operation failed; false when the drain has to stop. */
async function recordFailure(
  userId: string,
  entry: OutboxEntry,
  executor: OutboxExecutor,
  error: unknown,
  waiting: Set<string>,
): Promise<boolean> {
  if (isAppError(error) && error.retryable) {
    const attempts = entry.attempts + 1;
    if (executor.maxAttempts === undefined || attempts < executor.maxAttempts) {
      await store.save({ ...entry, status: 'pending', attempts });
      // A drain asked for meanwhile waits for the backoff too.
      again = null;
      scheduleRetry(userId, attempts);
      return false;
    }
    // An unknown outcome is not a failure: the server may have stored the operation. It waits
    // pending, with no attempt counted, for the next drain (the socket back open, D3).
    // Once the socket is back the row is sent again from 0 attempts (TG-792, D3, correcció 4).
    if (error.code === SEND_UNCERTAIN) {
      await store.save({ ...entry, status: 'pending', attempts: 0 });
      waiting.add(entry.kind);
      return true;
    }
    // The last attempt failed too: the operation is failed with the code of this error.
    await fail(entry, error.code, attempts);
    refresh(entry, executor);
    return true;
  }
  // The session has to be renewed first: the server did not apply it. It waits, with no attempt
  // counted, for the next drain.
  if (isAppError(error) && error.status === 401) {
    await store.save({ ...entry, status: 'pending' });
    again = null;
    return false;
  }
  if (isAppError(error) && error.code === STALE_WRITE) {
    // A conflict stays in the outbox, failed, until the person discards it.
    await store.save({ ...entry, status: 'failed', errorCode: STALE_WRITE });
    try {
      executor.onStale?.(entry, error.current);
    } catch {
      // The cache keeps the old version until it is read again: the outbox goes on.
    }
    emit({ type: 'stale', entry, current: error.current });
    return true;
  }
  await fail(entry, isAppError(error) ? error.code : INTERNAL_ERROR, entry.attempts);
  // Refused for good: the optimistic change on screen is undone.
  refresh(entry, executor);
  return true;
}

/** Exponential backoff with jitter, up to MAX_RETRY_MS. */
function scheduleRetry(userId: string, attempts: number): void {
  clearTimeout(retryTimer);
  const base = Math.min(FIRST_RETRY_MS * 2 ** (attempts - 1), MAX_RETRY_MS);
  // Offline it waits: coming back online drains the outbox (useOutboxSync).
  retryTimer = setTimeout(() => {
    if (onlineManager.isOnline()) {
      drain(userId).catch((error: unknown) => logOfflineError('OUTBOX_DRAIN_FAILED', error));
    }
  }, jitter(base));
}

async function run(userId: string, runGeneration: number): Promise<void> {
  const isCurrent = () => runGeneration === generation;
  let next: string | null = userId;
  try {
    while (next && isCurrent()) {
      again = null;
      // An operation left in sending by a session that ended goes out again (TG-792): no other
      // send of this person is in flight here, since only one drain runs at a time.
      await store.resetSending(next);
      const waiting = new Set<string>();
      while (isCurrent() && (await sendNext(next, waiting)));
      next = isCurrent() ? again : null;
    }
  } finally {
    // Here, and not in a .finally of the promise: a drain asked for in between would be lost.
    if (isCurrent()) running = null;
  }
}

/**
 * Sends the pending operations of the person in FIFO order; only one drain runs at a time. A drain
 * asked for while one runs is not lost: it runs again when that one ends.
 */
export function drain(userId: string): Promise<void> {
  if (running) {
    again = userId;
    return running;
  }
  running = run(userId, generation);
  return running;
}

/**
 * A failed operation goes back to pending and the outbox is drained. Not a conflict: the server
 * has a newer version, so sending it again would be refused again.
 */
export async function retry(userId: string, id: number): Promise<void> {
  const entry = await store.get(userId, id);
  if (entry?.status !== 'failed' || entry.errorCode === STALE_WRITE) return;
  // With maxAttempts the retry gets its attempts again (TG-792); without it they are kept.
  const restart = executors.get(entry.kind)?.maxAttempts !== undefined;
  await store.save({
    ...entry,
    status: 'pending',
    errorCode: null,
    attempts: restart ? 0 : entry.attempts,
  });
  emit();
  await drain(userId);
}

/** Removes the operation and reads again what it had changed on screen. */
export async function discard(userId: string, id: number): Promise<void> {
  const entry = await store.get(userId, id);
  // One being sent may already be on the server: it cannot be taken back.
  if (entry?.status === 'sending') return;
  await store.remove(userId, id);
  emit();
  if (!entry) return;
  executors
    .get(entry.kind)
    ?.invalidates(entry)
    .forEach((queryKey) => {
      void queryClient.invalidateQueries({ queryKey });
    });
}

/** Every operation of the person, the oldest first. */
export function list(userId: string): Promise<OutboxEntry[]> {
  return store.list(userId);
}

/** The pending and sending operations of the person of the kinds, the oldest first. */
export function listWaiting(userId: string, kinds: string[]): Promise<OutboxEntry[]> {
  return store.listWaiting(userId, kinds);
}

/** The operations of the person over the resource and of the kind, the oldest first (TG-792). */
export function listByResource(
  userId: string,
  resourceKey: string,
  kind: string,
): Promise<OutboxEntry[]> {
  return store.listByResource(userId, resourceKey, kind);
}
