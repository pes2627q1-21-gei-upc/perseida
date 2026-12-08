/**
 * TG-66 PR 5b: operations of the outbox and a fake of the engine for the tests of its UI. The test
 * sets `entries`, and `emit` tells the subscribers as the engine would.
 */
import type { OutboxEntry, OutboxEvent } from '../src/shared/offline/outbox';

export function makeEntry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'outing.create',
    resourceKey: 'r1',
    payload: {},
    idempotencyKey: null,
    clientUpdatedAt: '2026-12-04T21:30:00.000Z',
    status: 'pending',
    errorCode: null,
    attempts: 0,
    createdAt: '2026-12-04T21:30:00.000Z',
    ...overrides,
  };
}

export function createFakeOutbox() {
  const listeners = new Set<(event: OutboxEvent) => void>();
  const fake = {
    entries: [] as OutboxEntry[],
    listeners,
    list: jest.fn(async (userId: string): Promise<OutboxEntry[]> =>
      fake.entries.filter((entry: OutboxEntry) => entry.userId === userId),
    ),
    retry: jest.fn<Promise<undefined>, [string, number]>(async () => undefined),
    discard: jest.fn<Promise<undefined>, [string, number]>(async () => undefined),
    subscribe: jest.fn((listener: (event: OutboxEvent) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    emit(event: OutboxEvent = { type: 'changed' }) {
      listeners.forEach((listener) => listener(event));
    },
  };
  return fake;
}
