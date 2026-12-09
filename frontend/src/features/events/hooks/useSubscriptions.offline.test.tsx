// TG-66 criteria 2, 3 and 4: following an event without connection goes to the outbox.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { launchEvent, lunarEvent, solarEvent } from '../../../../__mocks__/events';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { enqueue } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import type { AstronomicalEvent } from '../api/getEvents';
import { eventKeys } from './useEvents';
import { useToggleSubscription } from './useSubscriptions';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The engine has its own tests: here only what the hook hands it is checked.
jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

const USER_ID = mockUserProfile.id;

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const enqueued = () => jest.mocked(enqueue).mock.calls;
const sent = () =>
  fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => request.method !== 'GET');
const ids = () =>
  client.getQueryData<AstronomicalEvent[]>(eventKeys.subscriptions())?.map((event) => event.id);

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(eventKeys.subscriptions(), [lunarEvent, solarEvent]);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = (request) =>
    request.method === 'GET'
      ? new Response(JSON.stringify([lunarEvent, solarEvent]), {
          headers: { 'content-type': 'application/json' },
        })
      : new Response(null, { status: request.method === 'PUT' ? 201 : 204 });
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('useToggleSubscription without connection (TG-66)', () => {
  it('online, follows the event with the API and queues nothing', async () => {
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ event: launchEvent, subscribed: true });
    });

    expect(sent().map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['PUT', `/api/events/${launchEvent.id}/subscription`],
    ]);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues a subscription.subscribe and keeps the event among the followed ones', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      result.current.mutate({ event: launchEvent, subscribed: true });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toMatchObject({
      kind: 'subscription.subscribe',
      resourceKey: launchEvent.id,
      payload: { event_id: launchEvent.id },
    });
    expect(ids()).toEqual([launchEvent.id, lunarEvent.id, solarEvent.id]);
    expect(sent()).toHaveLength(0);
  });

  it('offline, queues a subscription.unsubscribe and keeps the event out', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      result.current.mutate({ event: lunarEvent, subscribed: false });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'subscription.unsubscribe',
      resourceKey: lunarEvent.id,
      payload: { event_id: lunarEvent.id },
    });
    expect(ids()).toEqual([solarEvent.id]);
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it and does not undo the change when the call fails for the network', async () => {
    answer = (request) => {
      if (request.method === 'GET') return new Response('[]');
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      result.current.mutate({ event: launchEvent, subscribed: true });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'subscription.subscribe',
      resourceKey: launchEvent.id,
      payload: { event_id: launchEvent.id },
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(ids()).toEqual([launchEvent.id, lunarEvent.id, solarEvent.id]);
  });
});

describe('the time of the read (TG-66, review de la PR #272)', () => {
  it('stays after following an event offline', async () => {
    const readAt = Date.parse('2026-12-01T10:00:00Z');
    client.setQueryData(eventKeys.subscriptions(), [lunarEvent], { updatedAt: readAt });
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => result.current.mutate({ event: launchEvent, subscribed: true }));

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(client.getQueryState(eventKeys.subscriptions())?.dataUpdatedAt).toBe(readAt);
  });
});
