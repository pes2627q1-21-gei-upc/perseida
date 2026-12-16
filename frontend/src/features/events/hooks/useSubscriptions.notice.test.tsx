// TG-66: following an event that goes to the outbox resolves null and says so in the toast.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent } from '../../../../__mocks__/events';
import { mockUserProfile } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import { enqueue } from '../../../shared/offline/outbox';
import { showToast } from '../../../shared/ui/Toast';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { chatKeys } from '../../chat/hooks/useChat';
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

jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

// The toast has its own tests: here only that the hook asks for it.
jest.mock('../../../shared/ui/Toast', () => ({ showToast: jest.fn() }));

let client: QueryClient;
let answer: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const saved = () => i18n.t('offline.saved');

/** Runs the write offline and returns how to read what `mutateAsync` resolved with. */
async function whenQueued<V>(
  useHook: () => { mutateAsync: (variables: V) => Promise<unknown> },
  variables: V,
) {
  onlineManager.setOnline(false);
  const { result } = await renderHook(useHook, { wrapper });
  let resolved: unknown = 'not yet';
  await act(async () => {
    result.current.mutateAsync(variables).then(
      (value) => (resolved = value),
      (error: unknown) => (resolved = error),
    );
  });
  await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
  return () => resolved;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(eventKeys.subscriptions(), [lunarEvent]);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = (request) =>
    request.method === 'GET'
      ? jsonResponse([lunarEvent])
      : new Response(null, { status: request.method === 'PUT' ? 201 : 204 });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(input as Request));
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('the notice of a queued subscription (TG-66)', () => {
  it('following offline resolves null and says it was saved to send later', async () => {
    const resolved = await whenQueued(() => useToggleSubscription(), {
      event: launchEvent,
      subscribed: true,
    });

    await waitFor(() => expect(resolved()).toBeNull());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(saved());
  });

  it('stopping following offline resolves null and says it was saved to send later', async () => {
    const resolved = await whenQueued(() => useToggleSubscription(), {
      event: lunarEvent,
      subscribed: false,
    });

    await waitFor(() => expect(resolved()).toBeNull());
    expect(showToast).toHaveBeenCalledWith(saved());
  });

  it('says it too when it is queued after a network failure', async () => {
    answer = (request) => {
      if (request.method === 'GET') return jsonResponse([lunarEvent]);
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      result.current.mutate({ event: launchEvent, subscribed: true });
    });

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(saved()));
  });

  it('says nothing when the API takes it at once', async () => {
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ event: launchEvent, subscribed: true });
    });

    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('a queued follow keeps the change made at once (TG-66, review of the PR 3)', () => {
  const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;

  beforeEach(() => {
    client.setQueryData(chatKeys.rooms, []);
  });

  // A refetch now would bring the server as it was and undo the star.
  it('offline, does not invalidate the subscriptions or the rooms of the chat', async () => {
    const resolved = await whenQueued(() => useToggleSubscription(), {
      event: launchEvent,
      subscribed: true,
    });

    await waitFor(() => expect(resolved()).toBeNull());
    expect(stale(eventKeys.subscriptions())).toBe(false);
    expect(stale(chatKeys.rooms)).toBe(false);
  });

  it('after a network failure with connection, does not invalidate them either', async () => {
    answer = (request) => {
      if (request.method === 'GET') return jsonResponse([lunarEvent]);
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      result.current.mutate({ event: launchEvent, subscribed: true });
    });

    await waitFor(() => expect(result.current.data).toBeNull());
    expect(stale(eventKeys.subscriptions())).toBe(false);
    expect(stale(chatKeys.rooms)).toBe(false);
  });

  it('with connection and success, invalidates both as before', async () => {
    const { result } = await renderHook(() => useToggleSubscription(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ event: launchEvent, subscribed: true });
    });

    await waitFor(() => expect(stale(chatKeys.rooms)).toBe(true));
    expect(stale(eventKeys.subscriptions())).toBe(true);
  });
});
