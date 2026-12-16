/**
 * TG-66 #790 (criteris 2 a 5), properties with fast-check: for any sequence of operations of two
 * people and any answers of the server (success, retryable, not retryable or STALE_WRITE), the
 * outbox sends in FIFO order, delivers each idempotency key at most once, leaves no edit or delete
 * over a resource that will not be created, and never touches the rows of another person.
 */
import fc from 'fast-check';

import type { AppError as AppErrorClass } from '../errors/AppError';
import type { OutboxEntry } from './outbox';

type OutboxModule = typeof import('./outbox');
type DbModule = typeof import('./db');

type User = 'u1' | 'u2';
type Action = 'create' | 'update' | 'delete';
type Outcome = 'ok' | 'retryable' | 'fatal' | 'stale';
type Command =
  { type: 'enqueue'; user: User; action: Action; resource: string } | { type: 'drain'; user: User };

interface Row {
  id: number;
  user_id: string;
  kind: string;
  resource_key: string | null;
  status: string;
  attempts: number;
  error_code: string | null;
  payload: string;
}

const user = fc.constantFrom<User>('u1', 'u2');
const command: fc.Arbitrary<Command> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constant('enqueue' as const),
      user,
      action: fc.constantFrom<Action>('create', 'update', 'delete'),
      resource: fc.constantFrom('r1', 'r2', 'r3'),
    }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('drain' as const), user }) },
);
const outcomes = fc.array(fc.constantFrom<Outcome>('ok', 'retryable', 'fatal', 'stale'), {
  minLength: 1,
  maxLength: 20,
});

let outbox: OutboxModule;
let db: DbModule;
let AppError: typeof AppErrorClass;
type Store = 'sqlite' | 'memory';
let store: Store;
let memory: typeof import('./memoryOutboxStore');
// The ids of the current run, to list the memory store (it has no listing).
let firstId = 1;
let lastId = 0;

/** SQLite on the device; memory on the web without cross-origin isolation (Safari). */
function setUp(kind: Store): void {
  store = kind;
  firstId = 1;
  lastId = 0;
  jest.useFakeTimers();
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = kind === 'sqlite' ? 'ios' : 'web';
  (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated = undefined;
  memory = require('./memoryOutboxStore') as typeof import('./memoryOutboxStore');
  const { queryClient } = require('../api/queryClient') as typeof import('../api/queryClient');
  jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  outbox = require('./outbox') as OutboxModule;
  db = require('./db') as DbModule;
  AppError = (require('../errors/AppError') as typeof import('../errors/AppError')).AppError;
  /* eslint-enable @typescript-eslint/no-require-imports */
}

afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function allRows(): Promise<Row[]> {
  if (store === 'sqlite') {
    const raw = await db.openOfflineDb();
    return raw.getAllAsync<Row>('SELECT * FROM outbox ORDER BY id');
  }
  const found: Row[] = [];
  for (let id = firstId; id <= lastId; id += 1) {
    for (const userId of ['u1', 'u2']) {
      const entry = await memory.memoryOutboxStore.get(userId, id);
      if (entry) {
        found.push({
          id: entry.id,
          user_id: entry.userId,
          kind: entry.kind,
          resource_key: entry.resourceKey,
          status: entry.status,
          attempts: entry.attempts,
          error_code: entry.errorCode,
          payload: JSON.stringify(entry.payload),
        });
      }
    }
  }
  return found;
}

function failure(outcome: Exclude<Outcome, 'ok'>): Error {
  if (outcome === 'retryable') {
    return new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
  }
  if (outcome === 'fatal') {
    return new AppError({ kind: 'http', code: 'OUTING_NOT_FOUND', status: 404, retryable: false });
  }
  return new AppError({
    kind: 'http',
    code: 'STALE_WRITE',
    status: 409,
    retryable: false,
    current: { id: 'x' },
  } as ConstructorParameters<typeof AppErrorClass>[0]);
}

async function run(commands: Command[], answers: Outcome[]): Promise<void> {
  // A clean outbox and no retry left from the previous run.
  jest.clearAllTimers();
  await db.wipeOfflineDb();
  firstId = lastId + 1;

  const sends: OutboxEntry[] = [];
  const conflicts: number[] = [];
  const delivered = new Map<string, number>();
  let answer = 0;
  for (const action of ['create', 'update', 'delete'] as const) {
    outbox.registerExecutor(`outing.${action}`, {
      send: async (entry: OutboxEntry) => {
        sends.push(entry);
        const outcome = answers[answer++ % answers.length];
        if (outcome === 'stale') conflicts.push(entry.id);
        if (outcome !== 'ok') throw failure(outcome);
        if (entry.idempotencyKey) {
          delivered.set(entry.idempotencyKey, (delivered.get(entry.idempotencyKey) ?? 0) + 1);
        }
      },
      invalidates: () => [],
      onStale: () => undefined,
    });
  }
  const succeeded: Record<User, number[]> = { u1: [], u2: [] };
  let key = 0;
  // A resource is created once: its key is a client id the app generates (client_id).
  const created = new Set<string>();

  for (const cmd of commands) {
    if (cmd.type === 'enqueue') {
      if (cmd.action === 'create') {
        if (created.has(`${cmd.user}:${cmd.resource}`)) continue;
        created.add(`${cmd.user}:${cmd.resource}`);
      }
      const before = await allRows();
      const pendingCreate = before.some(
        (row) =>
          row.user_id === cmd.user &&
          row.resource_key === cmd.resource &&
          row.kind === 'outing.create' &&
          row.status === 'pending',
      );
      // Merged only into a create never tried: one already tried may exist on the server.
      const untriedCreate = before.some(
        (row) =>
          row.user_id === cmd.user &&
          row.resource_key === cmd.resource &&
          row.kind === 'outing.create' &&
          row.status === 'pending' &&
          row.attempts === 0,
      );
      key += 1;
      const stored = await outbox.enqueue(cmd.user, {
        kind: `outing.${cmd.action}`,
        resourceKey: cmd.resource,
        payload: { step: key },
        idempotencyKey: `k${key}`,
      });
      if (stored) lastId = Math.max(lastId, stored.id);
      const after = await allRows();

      // A delete over a create that never left removes everything of that resource.
      if (cmd.action === 'delete' && untriedCreate) {
        expect(
          after.filter((row) => row.user_id === cmd.user && row.resource_key === cmd.resource),
        ).toEqual([]);
      }
      // Over a create already tried, the edit or delete is stored apart, behind it.
      if (cmd.action !== 'create' && pendingCreate && !untriedCreate) {
        const last = after[after.length - 1];
        expect(last).toEqual(
          expect.objectContaining({
            user_id: cmd.user,
            resource_key: cmd.resource,
            kind: `outing.${cmd.action}`,
            status: 'pending',
          }),
        );
        expect(after.length).toBe(before.length + 1);
      }
      // Nothing waits behind a create never tried of the same resource: it was merged into it.
      for (const create of after.filter(
        (row) => row.kind === 'outing.create' && row.status === 'pending' && row.attempts === 0,
      )) {
        expect(
          after.filter(
            (row) =>
              row.user_id === create.user_id &&
              row.resource_key === create.resource_key &&
              row.kind !== 'outing.create' &&
              row.id > create.id,
          ),
        ).toEqual([]);
      }
      // The rows of the other person are untouched.
      const other = (rows: Row[]) => rows.filter((row) => row.user_id !== cmd.user);
      expect(other(after)).toEqual(other(before));
    } else {
      const before = await allRows();
      const first = sends.length;
      const firstConflict = conflicts.length;
      const failedBefore = new Set(
        before.filter((row) => row.status !== 'pending').map((row) => row.id),
      );

      await outbox.drain(cmd.user);

      const sent = sends.slice(first);
      // Only the operations of the person of the session, and only pending ones.
      expect(sent.every((entry) => entry.userId === cmd.user)).toBe(true);
      expect(sent.some((entry) => failedBefore.has(entry.id))).toBe(false);
      // FIFO within the drain.
      const ids = sent.map((entry) => entry.id);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(new Set(ids).size).toBe(ids.length);
      // The other person's rows are exactly as they were.
      const after = await allRows();
      const other = (rows: Row[]) => rows.filter((row) => row.user_id !== cmd.user);
      expect(other(after)).toEqual(other(before));

      // PR 5b: a conflict is not removed, it stays failed with its code.
      for (const id of conflicts.slice(firstConflict)) {
        expect(after.find((row) => row.id === id)).toEqual(
          expect.objectContaining({ status: 'failed', error_code: 'STALE_WRITE' }),
        );
      }

      // Removed by this drain: delivered.
      succeeded[cmd.user].push(...ids.filter((id) => !after.some((row) => row.id === id)));
    }
  }

  // Each idempotency key reaches the server successfully at most once.
  for (const count of delivered.values()) expect(count).toBeLessThanOrEqual(1);
  // FIFO across drains: what leaves the outbox leaves in the order it came in.
  for (const ids of Object.values(succeeded)) {
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  }
}

describe.each<Store>(['sqlite', 'memory'])('outbox properties on %s (TG-66 #790)', (kind) => {
  beforeAll(() => setUp(kind));

  it('FIFO, at most once, no orphan edits or deletes and no rows of another person', async () => {
    // The store under test is the one of the platform.
    expect(db.isOfflineStoragePersistent()).toBe(kind === 'sqlite');
    await fc.assert(fc.asyncProperty(fc.array(command, { maxLength: 30 }), outcomes, run), {
      numRuns: 100,
    });
  });
});

/**
 * TG-62 (PR 3), «the last one wins»: for any sequence of `follow.set` of the same user with drains
 * in between and retryable errors, there is never more than one row never tried per resource, and
 * once the outbox is drained the simulated server ends in the state of the LAST intent.
 */
type FollowCommand =
  | { type: 'toggle'; following: boolean }
  | { type: 'drain'; fails: boolean }
  // Several intents at the same time (taps that come before the first one is stored).
  | { type: 'burst'; values: boolean[] }
  // A drain and a new intent at the same time: the new one may come between any two steps.
  | { type: 'race'; following: boolean; fails: boolean };

const followCommand: fc.Arbitrary<FollowCommand> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ type: fc.constant('toggle' as const), following: fc.boolean() }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('drain' as const), fails: fc.boolean() }) },
  {
    weight: 2,
    arbitrary: fc.record({
      type: fc.constant('burst' as const),
      values: fc.array(fc.boolean(), { minLength: 2, maxLength: 5 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      type: fc.constant('race' as const),
      following: fc.boolean(),
      fails: fc.boolean(),
    }),
  },
);

async function runFollows(commands: FollowCommand[]): Promise<void> {
  jest.clearAllTimers();
  await db.wipeOfflineDb();
  let server: boolean | undefined;
  let failNext = false;
  let last: boolean | undefined;
  outbox.registerExecutor('follow.set', {
    send: async (entry: OutboxEntry) => {
      if (failNext) throw failure('retryable');
      server = entry.payload.following as boolean;
    },
    invalidates: () => [],
  });

  for (const cmd of commands) {
    if (cmd.type === 'toggle') {
      last = cmd.following;
      await outbox.enqueue('u1', {
        kind: 'follow.set',
        resourceKey: 'user:a',
        payload: { user_id: 'a', following: cmd.following },
        supersede: true,
      });
      const untried = (await outbox.list('u1')).filter(
        (row) => row.status === 'pending' && row.attempts === 0,
      );
      expect(untried.length).toBeLessThanOrEqual(1);
    } else if (cmd.type === 'burst') {
      last = cmd.values[cmd.values.length - 1];
      await Promise.all(
        cmd.values.map((following) =>
          outbox.enqueue('u1', {
            kind: 'follow.set',
            resourceKey: 'user:a',
            payload: { user_id: 'a', following },
            supersede: true,
          }),
        ),
      );
      const untried = (await outbox.list('u1')).filter(
        (row) => row.status === 'pending' && row.attempts === 0,
      );
      expect(untried.length).toBeLessThanOrEqual(1);
    } else if (cmd.type === 'race') {
      last = cmd.following;
      failNext = cmd.fails;
      await Promise.all([
        outbox.drain('u1'),
        outbox.enqueue('u1', {
          kind: 'follow.set',
          resourceKey: 'user:a',
          payload: { user_id: 'a', following: cmd.following },
          supersede: true,
        }),
      ]);
    } else {
      failNext = cmd.fails;
      await outbox.drain('u1');
    }
  }

  failNext = false;
  await outbox.drain('u1');
  expect(await outbox.list('u1')).toEqual([]);
  if (last !== undefined) expect(server).toBe(last);
}

describe.each<Store>(['sqlite', 'memory'])('supersede properties on %s (TG-62)', (kind) => {
  beforeAll(() => setUp(kind));

  it('the server ends in the last intent and no more than one row waits untried', async () => {
    await fc.assert(fc.asyncProperty(fc.array(followCommand, { maxLength: 30 }), runFollows), {
      numRuns: 100,
    });
  });
});
