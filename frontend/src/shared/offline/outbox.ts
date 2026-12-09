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
/** An error that is not an AppError: the generic text of the catalogue. */
const INTERNAL_ERROR = 'INTERNAL_ERROR';
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 5 * 60 * 1000;

export interface OutboxOperation {
  kind: string;
  resourceKey: string | null;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
}

export interface OutboxExecutor {
  /** Makes the request; throws an AppError when it fails. */
  send(entry: OutboxEntry): Promise<void>;
  /** The TanStack Query keys to invalidate once it succeeds. */
  invalidates(entry: OutboxEntry): QueryKey[];
  /** Puts in the cache the resource as it is now on the server, after a 409 STALE_WRITE. */
  onStale?(entry: OutboxEntry, current: unknown): void;
}

export type OutboxEvent =
  { type: 'changed' } | { type: 'stale'; entry: OutboxEntry; current: unknown };

type Listener = (event: OutboxEvent) => void;

const store: OutboxStore = isOfflineStoragePersistent() ? sqliteOutboxStore : memoryOutboxStore;
const executors = new Map<string, OutboxExecutor>();
const listeners = new Set<Listener>();
let running: Promise<void> | null = null;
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

function emit(event: OutboxEvent = { type: 'changed' }): void {
  listeners.forEach((listener) => listener(event));
}

export function registerExecutor(kind: string, executor: OutboxExecutor): void {
  executors.set(kind, executor);
}

/** Tells the listener when the outbox changes or a write was stale; returns how to stop. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Stores an operation of the person, pending. Over a create never tried (it cannot exist on the
 * server yet) an edit merges into it and a delete removes them both. Returns the stored entry, or
 * null when nothing is left.
 */
export async function enqueue(
  userId: string,
  operation: OutboxOperation,
): Promise<OutboxEntry | null> {
  const { kind, resourceKey, payload } = operation;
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

/** Sends the next pending operation; false when the drain has to stop. */
async function sendNext(userId: string): Promise<boolean> {
  const next = await store.nextPending(userId);
  if (!next) return false;
  const executor = executors.get(next.kind);
  if (!executor) {
    // Nobody can send it (e.g. a kind of another version): failed, so it does not block the rest.
    await store.save({ ...next, status: 'failed', errorCode: INTERNAL_ERROR });
    emit();
    return true;
  }
  await store.save({ ...next, status: 'sending' });
  // Read again: an edit may have been merged into it, or a delete removed it, since it was read.
  const entry = await store.get(userId, next.id);
  if (!entry) return true;
  emit();
  let carryOn: boolean | undefined;
  try {
    carryOn = await deliver(userId, entry, executor);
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
): Promise<boolean> {
  try {
    await executor.send(entry);
  } catch (error) {
    return recordFailure(userId, entry, executor, error);
  }
  await store.remove(userId, entry.id);
  refresh(entry, executor);
  return true;
}

/** Reads again what the operation changed. */
function refresh(entry: OutboxEntry, executor: OutboxExecutor): void {
  executor.invalidates(entry).forEach((queryKey) => {
    void queryClient.invalidateQueries({ queryKey });
  });
}

/** Records why the operation failed; false when the drain has to stop. */
async function recordFailure(
  userId: string,
  entry: OutboxEntry,
  executor: OutboxExecutor,
  error: unknown,
): Promise<boolean> {
  if (isAppError(error) && error.retryable) {
    const attempts = entry.attempts + 1;
    await store.save({ ...entry, status: 'pending', attempts });
    // A drain asked for meanwhile waits for the backoff too.
    again = null;
    scheduleRetry(userId, attempts);
    return false;
  }
  // The session has to be renewed first: the server did not apply it. It waits, with no attempt
  // counted, for the next drain.
  if (isAppError(error) && error.status === 401) {
    await store.save({ ...entry, status: 'pending' });
    again = null;
    return false;
  }
  if (isAppError(error) && error.code === STALE_WRITE) {
    await store.remove(userId, entry.id);
    try {
      executor.onStale?.(entry, error.current);
    } catch {
      // The cache keeps the old version until it is read again: the outbox goes on.
    }
    emit({ type: 'stale', entry, current: error.current });
    return true;
  }
  const errorCode = isAppError(error) ? error.code : INTERNAL_ERROR;
  await store.save({ ...entry, status: 'failed', errorCode });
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
      while (isCurrent() && (await sendNext(next)));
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

/** A failed operation goes back to pending and the outbox is drained. */
export async function retry(userId: string, id: number): Promise<void> {
  const entry = await store.get(userId, id);
  if (entry?.status !== 'failed') return;
  await store.save({ ...entry, status: 'pending', errorCode: null });
  emit();
  await drain(userId);
}

export async function discard(userId: string, id: number): Promise<void> {
  // One being sent may already be on the server: it cannot be taken back.
  if ((await store.get(userId, id))?.status === 'sending') return;
  await store.remove(userId, id);
  emit();
}
