/**
 * TG-66 #790 (criteris 2 a 5): the outbox of the offline mode. It runs on the SQLite of Node
 * (`__mocks__/expo-sqlite.js`); the executors are the ones of these tests (the features register
 * theirs in PRs 3 and 4).
 */
import type * as SQLite from 'expo-sqlite';

import caLocale from '../../../locales/ca.json';
import type { AppError as AppErrorClass, AppErrorInit } from '../errors/AppError';
import type { OutboxEntry, OutboxEvent, OutboxExecutor } from './outbox';

type OutboxModule = typeof import('./outbox');
type DbModule = typeof import('./db');
type SQLiteMock = { openDatabaseAsync: jest.MockedFunction<typeof SQLite.openDatabaseAsync> };

type Store = 'sqlite' | 'memory';

interface Loaded {
  store: Store;
  outbox: OutboxModule;
  db: DbModule;
  memory: typeof import('./memoryOutboxStore');
  sqlite: SQLiteMock;
  invalidateQueries: jest.SpyInstance;
  AppError: typeof AppErrorClass;
}

/** Fresh modules (the engine keeps the executors and the running drain) on the given platform. */
function load(os: 'ios' | 'web' = 'ios', crossOriginIsolated?: boolean): Loaded {
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = os;
  (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated = crossOriginIsolated;
  const { queryClient } = require('../api/queryClient') as typeof import('../api/queryClient');
  return {
    store: os === 'web' && crossOriginIsolated !== true ? 'memory' : 'sqlite',
    outbox: require('./outbox') as OutboxModule,
    memory: require('./memoryOutboxStore') as typeof import('./memoryOutboxStore'),
    db: require('./db') as DbModule,
    sqlite: jest.requireMock('expo-sqlite') as SQLiteMock,
    invalidateQueries: jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined),
    AppError: (require('../errors/AppError') as typeof import('../errors/AppError')).AppError,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

interface Row {
  id: number;
  user_id: string;
  kind: string;
  resource_key: string | null;
  payload: string;
  idempotency_key: string | null;
  client_updated_at: string;
  status: string;
  error_code: string | null;
  attempts: number;
  created_at: string;
}

async function rows({ store, db, memory }: Loaded): Promise<Row[]> {
  if (store === 'sqlite') {
    const raw = await db.openOfflineDb();
    return raw.getAllAsync<Row>('SELECT * FROM outbox ORDER BY id');
  }
  // The memory store has no listing: every id of the test (they start at 1), of every person.
  const found: Row[] = [];
  for (let id = 1; id <= 100; id += 1) {
    for (const userId of ['u1', 'u2']) {
      const entry = await memory.memoryOutboxStore.get(userId, id);
      if (entry) found.push(toRow(entry));
    }
  }
  return found;
}

function toRow(entry: OutboxEntry): Row {
  return {
    id: entry.id,
    user_id: entry.userId,
    kind: entry.kind,
    resource_key: entry.resourceKey,
    payload: JSON.stringify(entry.payload),
    idempotency_key: entry.idempotencyKey,
    client_updated_at: entry.clientUpdatedAt,
    status: entry.status,
    error_code: entry.errorCode,
    attempts: entry.attempts,
    created_at: entry.createdAt,
  };
}

/** SQLite on the device; memory on the web without cross-origin isolation (Safari). */
function loadStore(store: Store): Loaded {
  return store === 'sqlite' ? load('ios') : load('web', false);
}

/** An executor that records what it sends and answers with the given outcomes, in order. */
function recorder(outcomes: (Error | 'ok')[] = []) {
  const sent: OutboxEntry[] = [];
  const executor: OutboxExecutor & {
    send: jest.Mock;
    invalidates: jest.Mock;
    onStale: jest.Mock;
  } = {
    send: jest.fn(async (entry: OutboxEntry) => {
      sent.push(entry);
      const outcome = outcomes.shift() ?? 'ok';
      if (outcome !== 'ok') throw outcome;
    }),
    invalidates: jest.fn((entry: OutboxEntry) => [['outings', entry.resourceKey]]),
    onStale: jest.fn(),
  };
  return { sent, executor };
}

const NOW = new Date('2026-12-04T21:30:00.000Z');
const CURRENT = {
  id: 'o1',
  title: 'Perseides des del Montsec',
  updated_at: '2026-12-04T21:00:00Z',
};

function errors(AppError: typeof AppErrorClass) {
  const make = (init: AppErrorInit) => new AppError(init);
  return {
    retryable: () => make({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    fatal: () => make({ kind: 'http', code: 'OUTING_NOT_FOUND', status: 404, retryable: false }),
    stale: () =>
      make({
        kind: 'http',
        code: 'STALE_WRITE',
        status: 409,
        retryable: false,
        current: CURRENT,
      } as AppErrorInit),
  };
}

/** The store the engine of the test uses. */
function storeOf(current: Loaded): import('./outboxStore').OutboxStore {
  if (current.store === 'memory') return current.memory.memoryOutboxStore;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('./outboxStore') as typeof import('./outboxStore')).sqliteOutboxStore;
}

/**
 * Stops the next call of a store method right after it has read, until `release`: the moment
 * another task can change the outbox under it. `reached` resolves when it is stopped there.
 */
function holdAfterRead(
  target: import('./outboxStore').OutboxStore,
  method: 'untriedCreate' | 'nextPending',
) {
  let release!: () => void;
  let arrive!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  const original = target[method].bind(target) as (
    ...args: string[]
  ) => Promise<OutboxEntry | null>;
  jest.spyOn(target, method).mockImplementationOnce(async (...args: string[]) => {
    const result = await original(...args);
    arrive();
    await gate;
    return result;
  });
  return { release, reached };
}

/** Executors for outing.create/update/delete that record, in order, what reaches the server. */
function server(current: Loaded, sendGate?: Promise<void>) {
  const received: { kind: string; payload: unknown }[] = [];
  let startSend!: () => void;
  const sending = new Promise<void>((resolve) => (startSend = resolve));
  for (const action of ['create', 'update', 'delete']) {
    current.outbox.registerExecutor(`outing.${action}`, {
      send: async (entry) => {
        startSend();
        if (sendGate && action === 'create') await sendGate;
        received.push({ kind: entry.kind, payload: entry.payload });
      },
      invalidates: () => [],
    });
  }
  return { received, sending };
}

/** Records the promise rejections nobody handles while the test runs. */
function watchUnhandledRejections() {
  const reasons: unknown[] = [];
  const listener = (reason: unknown) => reasons.push(reason);
  process.on('unhandledRejection', listener);
  return { reasons, stop: () => process.off('unhandledRejection', listener) };
}

let loaded: Loaded;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
});

describe.each<Store>(['sqlite', 'memory'])('the outbox on %s (TG-66)', (store) => {
  beforeEach(() => {
    loaded = loadStore(store);
  });

  describe('enqueue (TG-66 #790, criteri 2)', () => {
    it('stores the operation as pending, with the time of the device when the action was done', async () => {
      const { outbox } = loaded;

      const entry = await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'o1',
        payload: { title: 'Perseides' },
        idempotencyKey: null,
      });

      expect(entry).toEqual(
        expect.objectContaining({
          userId: 'u1',
          kind: 'outing.update',
          resourceKey: 'o1',
          payload: { title: 'Perseides' },
          idempotencyKey: null,
          clientUpdatedAt: NOW.toISOString(),
          status: 'pending',
          errorCode: null,
          attempts: 0,
        }),
      );
      expect(await rows(loaded)).toEqual([
        expect.objectContaining({
          id: entry?.id,
          user_id: 'u1',
          kind: 'outing.update',
          resource_key: 'o1',
          client_updated_at: NOW.toISOString(),
          status: 'pending',
          attempts: 0,
        }),
      ]);
      expect(JSON.parse((await rows(loaded))[0].payload)).toEqual({ title: 'Perseides' });
    });

    it('keeps its own copy of the payload: changing the object afterwards changes nothing (TG-66, revisió 2.4)', async () => {
      const { outbox } = loaded;
      const payload: Record<string, unknown> = { title: 'Perseides' };

      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload });
      payload.title = 'canviat';

      expect(JSON.parse((await rows(loaded))[0].payload)).toEqual({ title: 'Perseides' });
    });

    it('keeps the arrival order (FIFO)', async () => {
      const { outbox } = loaded;

      const first = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: {},
      });
      const second = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p2',
        payload: {},
      });

      expect(second!.id).toBeGreaterThan(first!.id);
    });
  });

  describe('merging over a resource not yet created on the server (TG-66 #790, criteri 4)', () => {
    const CREATE = { client_id: 'c1', title: 'Perseides', notes: 'Porteu manta' };

    it('create + edit is a single create with the final payload', async () => {
      const { outbox } = loaded;
      const created = await outbox.enqueue('u1', {
        kind: 'outing.create',
        resourceKey: 'c1',
        payload: CREATE,
        idempotencyKey: 'c1',
      });

      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'c1',
        payload: { title: 'Perseides 2026' },
      });

      const stored = await rows(loaded);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toEqual(
        expect.objectContaining({ id: created!.id, kind: 'outing.create', idempotency_key: 'c1' }),
      );
      expect(JSON.parse(stored[0].payload)).toEqual({ ...CREATE, title: 'Perseides 2026' });
    });

    it('create + delete removes both', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });

      await outbox.enqueue('u1', { kind: 'outing.delete', resourceKey: 'c1', payload: {} });

      expect(await rows(loaded)).toEqual([]);
    });

    it('create + edit + delete leaves nothing', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'c1',
        payload: { title: 'x' },
      });

      await outbox.enqueue('u1', { kind: 'outing.delete', resourceKey: 'c1', payload: {} });

      expect(await rows(loaded)).toEqual([]);
    });

    it('edit + edit sends both: the server already applies last-write-wins', async () => {
      const { outbox } = loaded;

      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'o1',
        payload: { title: 'a' },
      });
      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'o1',
        payload: { title: 'b' },
      });

      expect((await rows(loaded)).map((row) => row.kind)).toEqual([
        'outing.update',
        'outing.update',
      ]);
    });

    it('leaves the time of an edit out of the create it merges into: a create does not take it', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'o1', payload: { a: 1 } });

      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'o1',
        payload: { a: 2, client_updated_at: '2026-12-04T22:00:00.000Z' },
      });

      const [row] = await rows(loaded);
      expect(JSON.parse(row.payload)).toEqual({ a: 2 });
    });

    it('does not merge operations over different resources', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });

      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'c2',
        payload: { title: 'x' },
      });
      await outbox.enqueue('u1', { kind: 'outing.delete', resourceKey: 'c3', payload: {} });

      expect(await rows(loaded)).toHaveLength(3);
    });

    it('does not merge with the create of another person', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });

      await outbox.enqueue('u2', { kind: 'outing.delete', resourceKey: 'c1', payload: {} });

      expect((await rows(loaded)).map((row) => [row.user_id, row.kind])).toEqual([
        ['u1', 'outing.create'],
        ['u2', 'outing.delete'],
      ]);
    });

    it('does not merge with a create that is no longer pending (it failed)', async () => {
      const { outbox, AppError } = loaded;
      const { executor } = recorder([errors(AppError).fatal()]);
      outbox.registerExecutor('outing.create', executor);
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
      await outbox.drain('u1');

      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'c1',
        payload: { title: 'x' },
      });

      expect((await rows(loaded)).map((row) => [row.kind, row.status])).toEqual([
        ['outing.create', 'failed'],
        ['outing.update', 'pending'],
      ]);
    });

    // A create already tried may exist on the server, which answers a repeated client_id with the
    // first creation: an edit merged into it would be lost.
    it.each([
      ['outing.update', { title: 'x' }],
      ['outing.delete', {}],
    ] as const)(
      'does not merge %s with a create already tried (attempts > 0): it waits behind it',
      async (kind, payload) => {
        const { outbox, AppError } = loaded;
        const { executor } = recorder([errors(AppError).retryable()]);
        outbox.registerExecutor('outing.create', executor);
        await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
        await outbox.drain('u1');

        await outbox.enqueue('u1', { kind, resourceKey: 'c1', payload });

        const stored = await rows(loaded);
        expect(stored.map((row) => [row.kind, row.status, row.attempts])).toEqual([
          ['outing.create', 'pending', 1],
          [kind, 'pending', 0],
        ]);
        expect(JSON.parse(stored[0].payload)).toEqual(CREATE);
      },
    );
  });

  describe('races between merging and draining (TG-66, revisió 1)', () => {
    const CREATE = { client_id: 'c1', title: 'Perseides' };
    const LATER = {
      'outing.update': { payload: { title: 'Perseides 2026' } },
      'outing.delete': { payload: {} },
    } as const;

    it.each(['outing.update', 'outing.delete'] as const)(
      '%s read the create before the drain sent it: it is stored apart and reaches the server',
      async (kind) => {
        const { outbox } = loaded;
        const { received } = server(loaded);
        await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
        const held = holdAfterRead(storeOf(loaded), 'untriedCreate');

        const late = outbox.enqueue('u1', { kind, resourceKey: 'c1', ...LATER[kind] });
        await held.reached;
        await outbox.drain('u1');
        held.release();
        await late;
        await outbox.drain('u1');

        expect(received).toEqual([
          { kind: 'outing.create', payload: CREATE },
          { kind, payload: LATER[kind].payload },
        ]);
        expect(await rows(loaded)).toEqual([]);
      },
    );

    it.each(['outing.update', 'outing.delete'] as const)(
      '%s merging while the create is on its way: it is stored apart and reaches the server',
      async (kind) => {
        const { outbox } = loaded;
        let open!: () => void;
        const sendGate = new Promise<void>((resolve) => (open = resolve));
        const { received, sending } = server(loaded, sendGate);
        await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
        const held = holdAfterRead(storeOf(loaded), 'untriedCreate');

        const late = outbox.enqueue('u1', { kind, resourceKey: 'c1', ...LATER[kind] });
        await held.reached;
        const draining = outbox.drain('u1');
        await sending;
        held.release();
        await late;
        open();
        await draining;
        await outbox.drain('u1');

        expect(received).toEqual([
          { kind: 'outing.create', payload: CREATE },
          { kind, payload: LATER[kind].payload },
        ]);
        expect(await rows(loaded)).toEqual([]);
      },
    );

    it('an edit merged after the drain read the create still reaches the server', async () => {
      const { outbox } = loaded;
      const { received } = server(loaded);
      await outbox.enqueue('u1', { kind: 'outing.create', resourceKey: 'c1', payload: CREATE });
      const held = holdAfterRead(storeOf(loaded), 'nextPending');

      const draining = outbox.drain('u1');
      await held.reached;
      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'c1',
        payload: { title: 'Perseides 2026' },
      });
      held.release();
      await draining;
      await outbox.drain('u1');

      // Merged into the create, or sent after it: either way the server ends with the edit.
      const last = received[received.length - 1];
      expect(last.payload).toEqual(expect.objectContaining({ title: 'Perseides 2026' }));
      expect(await rows(loaded)).toEqual([]);
    });
  });

  describe('a create put back to pending after an interrupted send counts as tried (TG-66, revisió 2.1)', () => {
    it.each(['outing.update', 'outing.delete'] as const)(
      'after the store failed to record the outcome, %s is stored apart',
      async (kind) => {
        const { outbox, AppError } = loaded;
        outbox.registerExecutor('outing.create', recorder([errors(AppError).fatal()]).executor);
        await outbox.enqueue('u1', {
          kind: 'outing.create',
          resourceKey: 'c1',
          payload: { client_id: 'c1' },
        });
        const target = storeOf(loaded);
        const save = target.save.bind(target);
        let saves = 0;
        // The write of sending works; the one of the outcome (failed) does not.
        jest.spyOn(target, 'save').mockImplementation(async (entry) => {
          saves += 1;
          if (saves === 2) throw new Error('disk full');
          return save(entry);
        });
        await outbox.drain('u1').catch(() => undefined);
        jest.mocked(target.save).mockRestore();

        await outbox.enqueue('u1', { kind, resourceKey: 'c1', payload: { title: 'x' } });

        const stored = await rows(loaded);
        expect(stored.map((row) => [row.kind, row.status])).toEqual([
          ['outing.create', 'pending'],
          [kind, 'pending'],
        ]);
        expect(stored[0].attempts).toBeGreaterThanOrEqual(1);
      },
    );
  });

  describe('drain (TG-66 #790, criteris 3 i 5)', () => {
    it('sends the pending operations of the person in FIFO order and removes them', async () => {
      const { outbox } = loaded;
      const { sent, executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });
      await outbox.enqueue('u2', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p3', payload: { n: 3 } });

      await outbox.drain('u1');

      expect(sent.map((entry) => entry.payload)).toEqual([{ n: 1 }, { n: 3 }]);
      expect(sent.every((entry) => entry.userId === 'u1')).toBe(true);
      expect((await rows(loaded)).map((row) => [row.user_id, row.status])).toEqual([
        ['u2', 'pending'],
      ]);
    });

    it('marks the operation as sending while it is on its way', async () => {
      const { outbox } = loaded;
      const statuses: string[] = [];
      outbox.registerExecutor('post.create', {
        send: async () => {
          statuses.push(...(await rows(loaded)).map((row) => row.status));
        },
        invalidates: () => [],
      });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

      await outbox.drain('u1');

      expect(statuses).toEqual(['sending']);
    });

    it('invalidates the queries the executor names when it succeeds', async () => {
      const { outbox, invalidateQueries } = loaded;
      const { executor } = recorder();
      outbox.registerExecutor('outing.update', executor);
      await outbox.enqueue('u1', { kind: 'outing.update', resourceKey: 'o1', payload: {} });

      await outbox.drain('u1');

      expect(executor.invalidates).toHaveBeenCalledWith(
        expect.objectContaining({ resourceKey: 'o1' }),
      );
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['outings', 'o1'] });
    });

    it('runs only once at a time: a second call does not send anything twice', async () => {
      const { outbox } = loaded;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const send = jest.fn(async () => gate);
      outbox.registerExecutor('post.create', { send, invalidates: () => [] });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: {} });

      const first = outbox.drain('u1');
      const second = outbox.drain('u1');
      release();
      await Promise.all([first, second]);

      expect(send).toHaveBeenCalledTimes(2);
      expect(await rows(loaded)).toEqual([]);
    });

    describe('a drain asked for while the previous one is ending (TG-66, revisió 2)', () => {
      it.each([
        ['the same person', 'u1'],
        ['another person', 'u2'],
      ] as const)('sends the new operation of %s without another trigger', async (_, userId) => {
        const { outbox } = loaded;
        const target = storeOf(loaded);
        let held: ReturnType<typeof holdAfterRead> | undefined;
        let heldReady!: () => void;
        const ready = new Promise<void>((resolve) => (heldReady = resolve));
        const sent: unknown[] = [];
        outbox.registerExecutor('post.create', {
          send: async (entry) => {
            sent.push(entry.payload);
            // The next read is the last one of this drain: it finds nothing more to send.
            if (!held) {
              held = holdAfterRead(target, 'nextPending');
              heldReady();
            }
          },
          invalidates: () => [],
        });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });

        const draining = outbox.drain('u1');
        await ready;
        await held!.reached;
        await outbox.enqueue(userId, {
          kind: 'post.create',
          resourceKey: 'p2',
          payload: { n: 2 },
        });
        const asked = outbox.drain(userId);
        held!.release();
        await draining;
        await asked;
        await jest.advanceTimersByTimeAsync(0);

        expect(sent).toEqual([{ n: 1 }, { n: 2 }]);
        expect(await rows(loaded)).toEqual([]);
      });

      it('sends an operation put back by retry while the drain is ending', async () => {
        const { outbox, AppError } = loaded;
        const target = storeOf(loaded);
        const sent: unknown[] = [];
        let held: ReturnType<typeof holdAfterRead> | undefined;
        let heldReady!: () => void;
        const ready = new Promise<void>((resolve) => (heldReady = resolve));
        outbox.registerExecutor('post.create', {
          send: async (entry) => {
            sent.push(entry.payload);
            if (sent.length === 1) throw errors(AppError).fatal();
            // After p2, the next read is the last one of this drain.
            if (sent.length === 2) {
              held = holdAfterRead(target, 'nextPending');
              heldReady();
            }
          },
          invalidates: () => [],
        });
        const failed = await outbox.enqueue('u1', {
          kind: 'post.create',
          resourceKey: 'p1',
          payload: { n: 1 },
        });
        await outbox.drain('u1');
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });

        const draining = outbox.drain('u1');
        await ready;
        await held!.reached;
        const retrying = outbox.retry('u1', failed!.id);
        await jest.advanceTimersByTimeAsync(0);
        held!.release();
        await draining;
        await retrying;
        await jest.advanceTimersByTimeAsync(0);

        expect(sent).toEqual([{ n: 1 }, { n: 2 }, { n: 1 }]);
        expect(await rows(loaded)).toEqual([]);
      });
    });

    describe('a drain asked for in the microtasks after the previous one ended (TG-66, revisió 2.2)', () => {
      // However many microtasks after the last read the drain is asked for, it is not lost.
      it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])(
        'sends the new operation when asked %i microtasks after the last read',
        async (depth) => {
          const { outbox } = loaded;
          const target = storeOf(loaded);
          const { sent, executor } = recorder();
          outbox.registerExecutor('post.create', executor);
          await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });
          const nextPending = target.nextPending.bind(target);
          let reads = 0;
          let asked: Promise<void> | undefined;
          jest.spyOn(target, 'nextPending').mockImplementation(async (userId) => {
            reads += 1;
            if (reads !== 2) return nextPending(userId);
            // The last read of this drain: p2 arrives and a drain is asked for a bit later.
            await outbox.enqueue('u1', {
              kind: 'post.create',
              resourceKey: 'p2',
              payload: { n: 2 },
            });
            let later = Promise.resolve();
            for (let step = 0; step < depth; step += 1) later = later.then(() => undefined);
            void later.then(() => {
              asked = outbox.drain('u1');
            });
            return null;
          });

          await outbox.drain('u1');
          await jest.advanceTimersByTimeAsync(0);
          await asked;
          await jest.advanceTimersByTimeAsync(0);

          expect(sent.map((entry) => entry.payload)).toEqual([{ n: 1 }, { n: 2 }]);
        },
      );
    });

    describe('when the store or onStale throws (TG-66, revisió 3)', () => {
      it('puts the operation back to pending when the store fails to record the outcome', async () => {
        const { outbox, AppError } = loaded;
        outbox.registerExecutor('post.create', recorder([errors(AppError).fatal()]).executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
        const target = storeOf(loaded);
        const save = target.save.bind(target);
        let saves = 0;
        // The first write (sending) works; the one of the outcome (failed) does not.
        jest.spyOn(target, 'save').mockImplementation(async (entry) => {
          saves += 1;
          if (saves === 2) throw new Error('disk full');
          return save(entry);
        });

        await outbox.drain('u1').catch(() => undefined);

        expect((await rows(loaded)).map((row) => row.status)).toEqual(['pending']);
      });

      it('leaves nothing as sending and rejects nothing when onStale throws', async () => {
        const { outbox, AppError } = loaded;
        const { executor } = recorder([errors(AppError).stale()]);
        executor.onStale.mockImplementation(() => {
          throw new Error('cache write failed');
        });
        outbox.registerExecutor('outing.update', executor);
        await outbox.enqueue('u1', { kind: 'outing.update', resourceKey: 'o1', payload: {} });

        await expect(outbox.drain('u1')).resolves.toBeUndefined();

        expect((await rows(loaded)).filter((row) => row.status === 'sending')).toEqual([]);
      });

      it('the retry timer leaves no unhandled rejection when the store fails', async () => {
        const { outbox, AppError } = loaded;
        const watcher = watchUnhandledRejections();
        try {
          outbox.registerExecutor('post.create', recorder([errors(AppError).retryable()]).executor);
          await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
          await outbox.drain('u1');
          jest.spyOn(storeOf(loaded), 'nextPending').mockRejectedValueOnce(new Error('disk'));

          await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
          // Unhandled rejections are reported on a later turn of the event loop.
          await new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));

          expect(watcher.reasons).toEqual([]);
        } finally {
          watcher.stop();
        }
      });
    });

    describe('with a retryable error (network, 429 or 5xx)', () => {
      it('stops, keeps the operation pending with one more attempt and does not send the next ones', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).retryable()]);
        outbox.registerExecutor('post.create', executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });

        await outbox.drain('u1');

        expect(sent.map((entry) => entry.payload)).toEqual([{ n: 1 }]);
        expect((await rows(loaded)).map((row) => [row.status, row.attempts])).toEqual([
          ['pending', 1],
          ['pending', 0],
        ]);
      });

      it('tries again on its own after a wait, and then sends the rest', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).retryable()]);
        outbox.registerExecutor('post.create', executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });
        await outbox.drain('u1');

        await jest.advanceTimersByTimeAsync(0);
        expect(sent).toHaveLength(1);

        await jest.advanceTimersByTimeAsync(60 * 60 * 1000);

        expect(sent.map((entry) => entry.payload)).toEqual([{ n: 1 }, { n: 1 }, { n: 2 }]);
        expect(await rows(loaded)).toEqual([]);
      });

      it('a drain asked for during a send that fails retryably waits for the backoff (TG-66, revisió 2.3)', async () => {
        const { outbox, AppError } = loaded;
        let open!: () => void;
        const gate = new Promise<void>((resolve) => (open = resolve));
        const send = jest.fn(async () => {
          await gate;
          throw errors(AppError).retryable();
        });
        outbox.registerExecutor('post.create', { send, invalidates: () => [] });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

        const draining = outbox.drain('u1');
        await jest.advanceTimersByTimeAsync(0);
        const asked = outbox.drain('u1');
        open();
        await draining;
        await asked;
        await jest.advanceTimersByTimeAsync(0);

        expect(send).toHaveBeenCalledTimes(1);
        expect((await rows(loaded)).map((row) => [row.status, row.attempts])).toEqual([
          ['pending', 1],
        ]);
      });

      it('the retry timer sends nothing while offline (TG-66, revisió 4)', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).retryable()]);
        outbox.registerExecutor('post.create', executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
        await outbox.drain('u1');
        const reactQuery =
          jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
        reactQuery.onlineManager.setOnline(false);

        await jest.advanceTimersByTimeAsync(60 * 60 * 1000);

        expect(sent).toHaveLength(1);
        expect((await rows(loaded)).map((row) => [row.status, row.attempts])).toEqual([
          ['pending', 1],
        ]);
      });

      it('waits longer after each failure, up to a ceiling (exponential backoff)', async () => {
        const { outbox, AppError } = loaded;
        // The same jitter every time, so the waits can be compared.
        jest.spyOn(Math, 'random').mockReturnValue(0.5);
        const times: number[] = [];
        outbox.registerExecutor('post.create', {
          send: async () => {
            times.push(Date.now());
            throw errors(AppError).retryable();
          },
          invalidates: () => [],
        });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
        await outbox.drain('u1');

        await jest.advanceTimersByTimeAsync(12 * 60 * 60 * 1000);

        const waits = times.slice(1).map((time, index) => time - times[index]);
        expect(waits.length).toBeGreaterThanOrEqual(4);
        expect(waits[1]).toBeGreaterThan(waits[0]);
        expect(waits[2]).toBeGreaterThan(waits[1]);
        waits.slice(1).forEach((wait, index) => expect(wait).toBeGreaterThanOrEqual(waits[index]));
        // A base of 1 s, with the jitter of socketClient (between half the wait and the wait).
        expect(waits[0]).toBeGreaterThanOrEqual(500);
        expect(waits[0]).toBeLessThanOrEqual(1000);
        // The ceiling of 5 minutes: the last waits no longer grow and none goes past it.
        expect(waits[waits.length - 1]).toBe(waits[waits.length - 2]);
        expect(Math.max(...waits)).toBeLessThanOrEqual(5 * 60 * 1000);
        expect(waits[waits.length - 1]).toBeGreaterThanOrEqual(2.5 * 60 * 1000);
      });
    });

    it('fails an operation whose kind has no executor and goes on with the next ones (review de la PR #240)', async () => {
      const { outbox } = loaded;
      const { sent, executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      await outbox.enqueue('u1', { kind: 'quiz.answer', resourceKey: 'q1', payload: {} });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

      await outbox.drain('u1');

      expect(sent.map((entry) => entry.kind)).toEqual(['post.create']);
      expect((await rows(loaded)).map((row) => [row.kind, row.status, row.error_code])).toEqual([
        ['quiz.answer', 'failed', 'INTERNAL_ERROR'],
      ]);
    });

    describe('with an error that is not retryable', () => {
      it('marks the operation as failed with the error code and goes on with the next ones', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).fatal()]);
        outbox.registerExecutor('post.create', executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: { n: 1 } });
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });

        await outbox.drain('u1');

        expect(sent.map((entry) => entry.payload)).toEqual([{ n: 1 }, { n: 2 }]);
        expect((await rows(loaded)).map((row) => [row.status, row.error_code])).toEqual([
          ['failed', 'OUTING_NOT_FOUND'],
        ]);
      });

      it('reads again what it had changed on screen, so a refused change is not shown as done (review de la PR #248)', async () => {
        const { outbox, AppError, invalidateQueries } = loaded;
        outbox.registerExecutor('post.update', recorder([errors(AppError).fatal()]).executor);
        await outbox.enqueue('u1', { kind: 'post.update', resourceKey: 'p1', payload: {} });

        await outbox.drain('u1');

        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['outings', 'p1'] });
      });

      it('an error that is not an AppError fails with a generic code of the catalogue (TG-66, revisió 7)', async () => {
        const { outbox } = loaded;
        outbox.registerExecutor('post.create', recorder([new TypeError('boom')]).executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

        await outbox.drain('u1');

        const [row] = await rows(loaded);
        expect(row.status).toBe('failed');
        // The UI translates it with the texts of the errors that already exist.
        expect(Object.keys(caLocale.errors)).toContain(row.error_code);
      });

      it('does not send a failed operation again in the next drain', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).fatal()]);
        outbox.registerExecutor('post.create', executor);
        await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
        await outbox.drain('u1');

        await outbox.drain('u1');

        expect(sent).toHaveLength(1);
      });
    });

    describe('with a 409 STALE_WRITE', () => {
      it('removes the operation, hands current to the executor, tells the subscribers and goes on', async () => {
        const { outbox, AppError } = loaded;
        const { sent, executor } = recorder([errors(AppError).stale()]);
        outbox.registerExecutor('outing.update', executor);
        const events: OutboxEvent[] = [];
        outbox.subscribe((event) => events.push(event));
        await outbox.enqueue('u1', { kind: 'outing.update', resourceKey: 'o1', payload: { n: 1 } });
        await outbox.enqueue('u1', { kind: 'outing.update', resourceKey: 'o2', payload: { n: 2 } });

        await outbox.drain('u1');

        expect(executor.onStale).toHaveBeenCalledWith(
          expect.objectContaining({ resourceKey: 'o1' }),
          CURRENT,
        );
        expect(events).toContainEqual(expect.objectContaining({ type: 'stale', current: CURRENT }));
        expect(sent).toHaveLength(2);
        expect(await rows(loaded)).toEqual([]);
      });
    });
  });

  describe('edge cases of the engine (TG-66, revisió 11)', () => {
    it('does not merge an operation without resource with a create without resource', async () => {
      const { outbox } = loaded;
      await outbox.enqueue('u1', { kind: 'quiz.create', resourceKey: null, payload: { a: 1 } });

      await outbox.enqueue('u1', { kind: 'quiz.update', resourceKey: null, payload: { a: 2 } });

      expect((await rows(loaded)).map((row) => row.kind)).toEqual(['quiz.create', 'quiz.update']);
    });

    it('stores a missing idempotency key as null', async () => {
      const { outbox } = loaded;

      const entry = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: {},
      });

      expect(entry?.idempotencyKey).toBeNull();
      expect((await rows(loaded))[0].idempotency_key).toBeNull();
    });

    it('retry does nothing with an operation that is still pending', async () => {
      const { outbox } = loaded;
      const { sent, executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      const entry = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: {},
      });

      await outbox.retry('u1', entry!.id);
      await jest.advanceTimersByTimeAsync(0);

      expect(sent).toEqual([]);
      expect((await rows(loaded)).map((row) => row.status)).toEqual(['pending']);
    });

    it('goes on with the next operation when the one it took has disappeared (TG-66, revisió 2.5)', async () => {
      const { outbox } = loaded;
      const { sent, executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      const first = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: { n: 1 },
      });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: { n: 2 } });
      const target = storeOf(loaded);
      const get = target.get.bind(target);
      // Discarded right after the drain took it.
      jest.spyOn(target, 'get').mockImplementationOnce(async (userId, id) => {
        await target.remove(userId, first!.id);
        return get(userId, id);
      });

      await outbox.drain('u1');

      expect(sent.map((entry) => entry.payload)).toEqual([{ n: 2 }]);
      expect(await rows(loaded)).toEqual([]);
    });

    it('tells the subscribers when an operation starts sending', async () => {
      const { outbox } = loaded;
      const listener = jest.fn();
      let callsWhileSending = 0;
      outbox.registerExecutor('post.create', {
        send: async () => {
          callsWhileSending = listener.mock.calls.length;
        },
        invalidates: () => [],
      });
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
      outbox.subscribe(listener);

      await outbox.drain('u1');

      expect(callsWhileSending).toBeGreaterThanOrEqual(1);
    });

    it('tells the subscribers when an operation is discarded', async () => {
      const { outbox } = loaded;
      const entry = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: {},
      });
      const listener = jest.fn();
      outbox.subscribe(listener);

      await outbox.discard('u1', entry!.id);

      expect(listener).toHaveBeenCalledWith({ type: 'changed' });
    });

    it('handles a STALE_WRITE of an executor without onStale', async () => {
      const { outbox, AppError } = loaded;
      outbox.registerExecutor('outing.update', {
        send: async () => {
          throw errors(AppError).stale();
        },
        invalidates: () => [],
      });
      const events: OutboxEvent[] = [];
      outbox.subscribe((event) => events.push(event));
      await outbox.enqueue('u1', { kind: 'outing.update', resourceKey: 'o1', payload: {} });

      await expect(outbox.drain('u1')).resolves.toBeUndefined();

      expect(events).toContainEqual(expect.objectContaining({ type: 'stale', current: CURRENT }));
      expect(await rows(loaded)).toEqual([]);
    });
  });

  describe('wipeOfflineDb (TG-66, criteri 7)', () => {
    it('empties the outbox, of every person', async () => {
      const { outbox, db } = loaded;
      const { sent, executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
      await outbox.enqueue('u2', { kind: 'post.create', resourceKey: 'p2', payload: {} });

      await db.wipeOfflineDb();
      await outbox.drain('u1');
      await outbox.drain('u2');

      expect(sent).toEqual([]);
      expect(await rows(loaded)).toEqual([]);
    });
  });

  describe('an expired session and a send in flight (TG-66, reviews de #240 i #272)', () => {
    const UPDATE = { kind: 'outing.update', resourceKey: 'o1', payload: {}, idempotencyKey: null };

    it('keeps the operation pending after a 401 and stops the drain', async () => {
      const { outbox, AppError } = loaded;
      const expired = new AppError({
        kind: 'http',
        code: 'INVALID_SESSION',
        status: 401,
        retryable: false,
      });
      const { sent, executor } = recorder([expired]);
      outbox.registerExecutor('outing.update', executor);
      await outbox.enqueue('u1', UPDATE);
      await outbox.enqueue('u1', { ...UPDATE, resourceKey: 'o2' });

      await outbox.drain('u1');

      expect(sent).toHaveLength(1);
      expect((await rows(loaded)).map((row) => row.status)).toEqual(['pending', 'pending']);
    });

    it('does not discard an operation that is being sent', async () => {
      const { outbox } = loaded;
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started = () => {};
      const sending = new Promise<void>((resolve) => {
        started = resolve;
      });
      const { executor } = recorder();
      executor.send.mockImplementation(async () => {
        started();
        await gate;
      });
      outbox.registerExecutor('outing.update', executor);
      const entry = await outbox.enqueue('u1', UPDATE);
      const drained = outbox.drain('u1');
      await sending;

      await outbox.discard('u1', entry!.id);

      expect(await rows(loaded)).toHaveLength(1);
      release();
      await drained;
    });
  });

  describe('retry and discard (TG-66 #790)', () => {
    async function failedEntry(): Promise<{ id: number; sent: OutboxEntry[] }> {
      const { outbox, AppError } = loaded;
      const { sent, executor } = recorder([errors(AppError).fatal()]);
      outbox.registerExecutor('post.create', executor);
      const entry = await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: {},
      });
      await outbox.drain('u1');
      return { id: entry!.id, sent };
    }

    it('retry puts a failed operation back to pending and sends it', async () => {
      const { outbox } = loaded;
      const { id, sent } = await failedEntry();

      await outbox.retry('u1', id);
      await jest.advanceTimersByTimeAsync(0);

      expect(sent).toHaveLength(2);
      expect(await rows(loaded)).toEqual([]);
    });

    it('discard removes the operation', async () => {
      const { outbox } = loaded;
      const { id } = await failedEntry();

      await outbox.discard('u1', id);

      expect(await rows(loaded)).toEqual([]);
    });

    it('never touches the operation of another person', async () => {
      const { outbox } = loaded;
      const { id, sent } = await failedEntry();

      await outbox.retry('u2', id);
      await outbox.discard('u2', id);
      await jest.advanceTimersByTimeAsync(0);

      expect(sent).toHaveLength(1);
      expect((await rows(loaded)).map((row) => [row.user_id, row.status])).toEqual([
        ['u1', 'failed'],
      ]);
    });
  });

  describe('subscribe (TG-66 #790)', () => {
    it('tells the listener when the outbox changes, until it unsubscribes', async () => {
      const { outbox } = loaded;
      const { executor } = recorder();
      outbox.registerExecutor('post.create', executor);
      const listener = jest.fn();
      const unsubscribe = outbox.subscribe(listener);

      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });
      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      await outbox.drain('u1');
      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      unsubscribe();
      await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p2', payload: {} });
      expect(listener).not.toHaveBeenCalled();
    });
  });
});

describe('the outbox on sqlite after the app closed mid-send (TG-66, revisió 2.1)', () => {
  it.each(['outing.update', 'outing.delete'] as const)(
    'a create left as sending counts as tried: %s is stored apart',
    async (kind) => {
      loaded = loadStore('sqlite');
      const raw = await loaded.sqlite.openDatabaseAsync('perseida-offline.db');
      await raw.execAsync(
        `CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
           kind TEXT NOT NULL, resource_key TEXT, payload TEXT NOT NULL, idempotency_key TEXT,
           client_updated_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT,
           attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
         CREATE TABLE query_cache (user_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL,
           updated_at TEXT NOT NULL, PRIMARY KEY (user_id, key));
         INSERT INTO outbox (user_id, kind, resource_key, payload, client_updated_at, status,
           attempts, created_at)
           VALUES ('u1', 'outing.create', 'c1', '{"client_id":"c1"}', '2026-12-04T10:00:00.000Z',
             'sending', 0, '2026-12-04T10:00:00.000Z');
         PRAGMA user_version = 1;`,
      );

      await loaded.outbox.enqueue('u1', { kind, resourceKey: 'c1', payload: { title: 'x' } });

      const stored = await rows(loaded);
      expect(stored.map((row) => [row.kind, row.status])).toEqual([
        ['outing.create', 'pending'],
        [kind, 'pending'],
      ]);
      expect(stored[0].attempts).toBeGreaterThanOrEqual(1);
    },
  );
});

describe('the outbox in memory (TG-66)', () => {
  it('is the store on the web when crossOriginIsolated is not defined', async () => {
    loaded = load('web', undefined);
    const { outbox, sqlite } = loaded;
    outbox.registerExecutor('post.create', recorder().executor);
    await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

    await outbox.drain('u1');

    expect(sqlite.openDatabaseAsync).not.toHaveBeenCalled();
  });

  it('never opens SQLite on the web without cross-origin isolation', async () => {
    loaded = loadStore('memory');
    const { outbox, sqlite } = loaded;
    outbox.registerExecutor('post.create', recorder().executor);
    await outbox.enqueue('u1', { kind: 'post.create', resourceKey: 'p1', payload: {} });

    await outbox.drain('u1');

    expect(sqlite.openDatabaseAsync).not.toHaveBeenCalled();
  });
});

describe.each<Store>(['sqlite', 'memory'])(
  'the outbox on %s and the session that ends (TG-66, review de la PR #240)',
  (store) => {
    beforeEach(() => {
      loaded = loadStore(store);
    });

    const op = { kind: 'outing.update', resourceKey: 'o1', payload: { title: 'Perseides' } };

    it('does not send what the drain of a retry timer finds after a wipe (criteri 7)', async () => {
      const { outbox, db, AppError } = loaded;
      const { executor, sent } = recorder([errors(AppError).retryable()]);
      outbox.registerExecutor('outing.update', executor);
      await outbox.enqueue('u1', op);
      await outbox.drain('u1');
      expect(sent).toHaveLength(1);

      await db.wipeOfflineDb();
      await outbox.enqueue('u1', { ...op, resourceKey: 'o2' });
      await jest.advanceTimersByTimeAsync(10 * 60 * 1000);

      expect(sent).toHaveLength(1);
    });

    it('does not go on with a drain asked for by another person when a wipe comes in between', async () => {
      const { outbox, db } = loaded;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const sent: string[] = [];
      outbox.registerExecutor('outing.update', {
        send: async (entry) => {
          sent.push(entry.userId);
          if (entry.userId === 'u1') await gate;
        },
        invalidates: () => [],
      });
      await outbox.enqueue('u1', op);
      const first = outbox.drain('u1');
      await jest.advanceTimersByTimeAsync(0);
      void outbox.drain('u2');

      await db.wipeOfflineDb();
      await outbox.enqueue('u2', op);
      release();
      await first;
      await jest.advanceTimersByTimeAsync(0);

      expect(sent).toEqual(['u1']);
    });

    it('lets a new drain run after the wipe', async () => {
      const { outbox, db } = loaded;
      const { executor, sent } = recorder();
      outbox.registerExecutor('outing.update', executor);
      await db.wipeOfflineDb();
      await outbox.enqueue('u2', op);

      await outbox.drain('u2');

      expect(sent.map((entry) => entry.userId)).toEqual(['u2']);
    });
  },
);

describe.each<Store>(['sqlite', 'memory'])(
  'the outbox on %s when the delivery cannot be recorded or the drain fails (TG-66, review de la PR #240)',
  (store) => {
    beforeEach(() => {
      loaded = loadStore(store);
    });

    it('puts back to pending, as tried and with its idempotency key, an operation sent whose removal failed', async () => {
      const { outbox } = loaded;
      const { executor, sent } = recorder();
      outbox.registerExecutor('post.create', executor);
      await outbox.enqueue('u1', {
        kind: 'post.create',
        resourceKey: 'p1',
        payload: { body: 'hola' },
        idempotencyKey: 'client-1',
      });
      jest.spyOn(storeOf(loaded), 'remove').mockRejectedValueOnce(new Error('disk full'));

      await expect(outbox.drain('u1')).rejects.toThrow('disk full');
      expect(await rows(loaded)).toEqual([
        expect.objectContaining({ status: 'pending', attempts: 1, idempotency_key: 'client-1' }),
      ]);
      await outbox.drain('u1');

      // The same key goes out again: the server answers the repeated one with the first result.
      expect(sent.map((entry) => entry.idempotencyKey)).toEqual(['client-1', 'client-1']);
    });

    it('logs, with a stable code, the drain of a retry that fails', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { outbox, AppError } = loaded;
      outbox.registerExecutor('outing.update', recorder([errors(AppError).retryable()]).executor);
      await outbox.enqueue('u1', {
        kind: 'outing.update',
        resourceKey: 'o1',
        payload: { title: 'Perseides' },
      });
      await outbox.drain('u1');
      jest.spyOn(storeOf(loaded), 'nextPending').mockRejectedValueOnce(new Error('disk full'));

      await jest.advanceTimersByTimeAsync(10 * 60 * 1000);

      expect(warn).toHaveBeenCalledWith('[offline] OUTBOX_DRAIN_FAILED', 'disk full');
    });
  },
);
