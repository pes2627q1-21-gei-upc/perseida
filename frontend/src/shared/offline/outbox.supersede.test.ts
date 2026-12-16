/**
 * TG-62 (PR 3): «the last one wins». An operation with `supersede` replaces the rows of its own
 * kind and resource that were never tried; the ones already tried or on their way are respected
 * and the new one goes behind them (FIFO). It runs on both stores, like the rest of the engine.
 */
import type { AppError as AppErrorClass } from '../errors/AppError';
import type { OutboxEntry, OutboxEvent, OutboxExecutor } from './outbox';

type OutboxModule = typeof import('./outbox');
type Store = 'sqlite' | 'memory';

interface Loaded {
  outbox: OutboxModule;
  AppError: typeof AppErrorClass;
}

/** Fresh modules (the engine keeps the executors and the running drain) on the given store. */
function loadStore(store: Store): Loaded {
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Platform } = require('react-native') as typeof import('react-native');
  Platform.OS = store === 'sqlite' ? 'ios' : 'web';
  (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated = undefined;
  const { queryClient } = require('../api/queryClient') as typeof import('../api/queryClient');
  jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  return {
    outbox: require('./outbox') as OutboxModule,
    AppError: (require('../errors/AppError') as typeof import('../errors/AppError')).AppError,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

const KIND = 'follow.set';
const set = (following: boolean, extra: Record<string, unknown> = {}) => ({
  kind: KIND,
  resourceKey: 'user:a',
  payload: { user_id: 'a', following, ...extra },
  supersede: true,
});

let current: Loaded;
let store_: Store;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-09T10:00:00.000Z') });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each<Store>(['sqlite', 'memory'])('enqueue with supersede on %s (TG-62)', (store) => {
  beforeEach(() => {
    store_ = store;
    current = loadStore(store);
  });

  it('replaces the pending row never tried of the same kind and resource', async () => {
    const { outbox } = current;
    await outbox.enqueue('u1', set(true));

    const last = await outbox.enqueue('u1', set(false));

    const rows = await outbox.list('u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: last!.id, payload: { user_id: 'a', following: false } });
  });

  it('five toggles in a row leave a single row, the last one', async () => {
    const { outbox } = current;
    for (const following of [true, false, true, false, true]) {
      await outbox.enqueue('u1', set(following));
    }

    const rows = await outbox.list('u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.following).toBe(true);
  });

  it('keeps a row already tried (attempts > 0) and puts the new one behind it', async () => {
    const { outbox, AppError } = current;
    outbox.registerExecutor(KIND, {
      send: async () => {
        throw new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
      },
      invalidates: () => [],
    });
    const tried = await outbox.enqueue('u1', set(true));
    await outbox.drain('u1');
    expect((await outbox.list('u1'))[0]).toMatchObject({ status: 'pending', attempts: 1 });

    const last = await outbox.enqueue('u1', set(false));

    const rows = await outbox.list('u1');
    expect(rows.map((row) => row.id)).toEqual([tried!.id, last!.id]);
    expect(rows.map((row) => row.payload.following)).toEqual([true, false]);
  });

  it('keeps a row that is on its way (sending) and puts the new one behind it', async () => {
    const { outbox } = current;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const sending = new Promise<void>((resolve) => (started = resolve));
    outbox.registerExecutor(KIND, {
      send: async () => {
        started();
        await gate;
      },
      invalidates: () => [],
    });
    await outbox.enqueue('u1', set(true));
    const drained = outbox.drain('u1');
    await sending;

    await outbox.enqueue('u1', set(false));

    const rows = await outbox.list('u1');
    expect(rows.map((row) => [row.status, row.payload.following])).toEqual([
      ['sending', true],
      ['pending', false],
    ]);
    release();
    await drained;
  });

  it('keeps a failed row and puts the new one behind it', async () => {
    const { outbox, AppError } = current;
    outbox.registerExecutor(KIND, {
      send: async () => {
        throw new AppError({ kind: 'http', code: 'USER_NOT_FOUND', status: 404, retryable: false });
      },
      invalidates: () => [],
    });
    await outbox.enqueue('u1', set(true));
    await outbox.drain('u1');

    await outbox.enqueue('u1', set(false));

    const rows = await outbox.list('u1');
    expect(rows.map((row) => [row.status, row.payload.following])).toEqual([
      ['failed', true],
      ['pending', false],
    ]);
  });

  it('does not touch other kinds over the same resource', async () => {
    const { outbox } = current;
    await outbox.enqueue('u1', { kind: 'other.kind', resourceKey: 'user:a', payload: { n: 1 } });

    await outbox.enqueue('u1', set(true));

    expect((await outbox.list('u1')).map((row) => row.kind)).toEqual(['other.kind', KIND]);
  });

  it('does not touch the same kind over another resource', async () => {
    const { outbox } = current;
    await outbox.enqueue('u1', { ...set(true), resourceKey: 'user:b' });

    await outbox.enqueue('u1', set(true));

    expect((await outbox.list('u1')).map((row) => row.resourceKey)).toEqual(['user:b', 'user:a']);
  });

  it('does not touch the rows of another person', async () => {
    const { outbox } = current;
    await outbox.enqueue('u2', set(true));

    await outbox.enqueue('u1', set(false));

    expect(await outbox.list('u2')).toHaveLength(1);
    expect(await outbox.list('u1')).toHaveLength(1);
  });

  it('without a resource it does nothing: both rows stay', async () => {
    const { outbox } = current;
    const loose = { kind: KIND, resourceKey: null, payload: { n: 1 }, supersede: true };
    await outbox.enqueue('u1', loose);

    await outbox.enqueue('u1', { ...loose, payload: { n: 2 } });

    expect(await outbox.list('u1')).toHaveLength(2);
  });

  it('without supersede the rows pile up, as before', async () => {
    const { outbox } = current;
    const plain = { kind: KIND, resourceKey: 'user:a', payload: { following: true } };
    await outbox.enqueue('u1', plain);

    await outbox.enqueue('u1', { ...plain, payload: { following: false } });

    expect(await outbox.list('u1')).toHaveLength(2);
  });

  it('with supersede false the rows pile up too', async () => {
    const { outbox } = current;
    await outbox.enqueue('u1', set(true));

    await outbox.enqueue('u1', { ...set(false), supersede: false });

    expect(await outbox.list('u1')).toHaveLength(2);
  });

  it('tells the subscribers that the outbox changed', async () => {
    const { outbox } = current;
    await outbox.enqueue('u1', set(true));
    const events: OutboxEvent[] = [];
    outbox.subscribe((event) => events.push(event));

    await outbox.enqueue('u1', set(false));

    expect(events).toEqual([{ type: 'changed' }]);
  });

  it('two enqueues at the same time leave a single row, the last one called', async () => {
    const { outbox } = current;

    await Promise.all([outbox.enqueue('u1', set(true)), outbox.enqueue('u1', set(false))]);

    const rows = await outbox.list('u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.following).toBe(false);
  });

  it('five enqueues at the same time leave a single row, the last one called', async () => {
    const { outbox } = current;

    await Promise.all(
      [true, false, true, false, true].map((following) => outbox.enqueue('u1', set(following))),
    );

    const rows = await outbox.list('u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.following).toBe(true);
  });

  it('enqueues of other people or other resources at the same time do not replace each other', async () => {
    const { outbox } = current;

    await Promise.all([
      outbox.enqueue('u1', set(true)),
      outbox.enqueue('u2', set(true)),
      outbox.enqueue('u1', { ...set(true), resourceKey: 'user:b' }),
    ]);

    expect(await outbox.list('u1')).toHaveLength(2);
    expect(await outbox.list('u2')).toHaveLength(1);
  });

  it('a new intent that comes between reading the next row and marking it sending replaces it: only the new one is sent', async () => {
    const { outbox } = current;
    const sent: OutboxEntry[] = [];
    outbox.registerExecutor(KIND, {
      send: async (entry) => void sent.push(entry),
      invalidates: () => [],
    });
    await outbox.enqueue('u1', set(true));
    // The store of the engine, instrumented: the new intent arrives right after nextPending read the
    // old row and before the drain marks it as sending.
    /* eslint-disable @typescript-eslint/no-require-imports */
    const store =
      store_ === 'sqlite'
        ? (require('./outboxStore') as typeof import('./outboxStore')).sqliteOutboxStore
        : (require('./memoryOutboxStore') as typeof import('./memoryOutboxStore'))
            .memoryOutboxStore;
    /* eslint-enable @typescript-eslint/no-require-imports */
    const original = store.nextPending.bind(store);
    let injected = false;
    jest.spyOn(store, 'nextPending').mockImplementation(async (...args) => {
      const next = await original(...args);
      if (!injected) {
        injected = true;
        await outbox.enqueue('u1', set(false));
      }
      return next;
    });

    await outbox.drain('u1');

    expect(sent.map((entry) => entry.payload.following)).toEqual([false]);
    expect(await outbox.list('u1')).toEqual([]);
  });

  it('sends only the last intent when it drains', async () => {
    const { outbox } = current;
    const sent: OutboxEntry[] = [];
    const executor: OutboxExecutor = {
      send: async (entry) => void sent.push(entry),
      invalidates: () => [],
    };
    outbox.registerExecutor(KIND, executor);
    await outbox.enqueue('u1', set(true));
    await outbox.enqueue('u1', set(false));

    await outbox.drain('u1');

    expect(sent.map((entry) => entry.payload.following)).toEqual([false]);
  });
});
