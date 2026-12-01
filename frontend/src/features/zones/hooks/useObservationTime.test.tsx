import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { useObservationTime } from './useObservationTime';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

/** A fixed "now": after launchEvent and meteorShowerEvent start, before lunarEvent starts. */
const NOW = new Date('2026-11-10T12:00:00Z');

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function urlOf(input: RequestInfo | URL): URL {
  if (typeof input === 'string') return new URL(input);
  return input instanceof URL ? input : new URL(input.url);
}

function mockEvents(active: readonly object[], upcoming: readonly object[]) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = urlOf(input);
    if (pathname === '/api/events/active') return jsonResponse(active);
    if (pathname === '/api/events/upcoming') return jsonResponse(upcoming);
    throw new Error(`unexpected request to ${pathname}`);
  });
}

beforeEach(() => {
  // Only the clock is fake: the timers of react-query and waitFor keep running.
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
});

afterEach(() => {
  jest.useRealTimers();
  client.clear();
  jest.restoreAllMocks();
});

describe('useObservationTime (TG-72, time of the forecast)', () => {
  it('is not ready while the events load, and has no time yet', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => new Promise<Response>(() => undefined));

    const { result } = await renderHook(() => useObservationTime(lunarEvent.id), { wrapper });

    expect(result.current).toEqual({ ready: false, at: undefined });
  });

  it('gives the start of the event as the API sent it when it is still to come', async () => {
    mockEvents([meteorShowerEvent], [lunarEvent]);

    const { result } = await renderHook(() => useObservationTime(lunarEvent.id), { wrapper });

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.at).toBe(lunarEvent.starts_at);
  });

  it('gives no time when the event has already started', async () => {
    mockEvents([meteorShowerEvent], [launchEvent]);

    const { result } = await renderHook(() => useObservationTime(meteorShowerEvent.id), {
      wrapper,
    });

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.at).toBeUndefined();
  });

  it('gives no time when the event starts exactly now', async () => {
    const startingNow = { ...lunarEvent, starts_at: NOW.toISOString() };
    mockEvents([], [startingNow]);

    const { result } = await renderHook(() => useObservationTime(startingNow.id), { wrapper });

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.at).toBeUndefined();
  });

  it('gives no time, but is ready, when the events loaded and the event is not among them', async () => {
    mockEvents([meteorShowerEvent], [lunarEvent]);

    const { result } = await renderHook(() => useObservationTime('not-an-event-of-the-map'), {
      wrapper,
    });

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.at).toBeUndefined();
  });
});
