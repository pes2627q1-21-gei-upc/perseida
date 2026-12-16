// TG-62 (PR 3): the reads of the follows: the ids of the followed ones and the own counters.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import { wipeOfflineDb } from '../../../shared/offline/db';
import { enqueue } from '../../../shared/offline/outbox';
import { isPersistedQuery } from '../../../shared/offline/queryPersistence';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { publicUserKeys } from '../../profile/hooks/usePublicUser';
import { followKeys } from './followKeys';
import { useFollowingIds } from './useFollowingIds';
import { useMyFollowCounts } from './useMyFollowCounts';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let client: QueryClient;
let fetchSpy: jest.SpyInstance;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const paths = () => fetchSpy.mock.calls.map(([input]) => new URL((input as Request).url).pathname);

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL((input as Request).url);
    if (pathname === '/api/users/me/following/ids') return jsonResponse({ ids: ['u2', 'u3'] });
    return jsonResponse({
      ...mockPublicUser,
      id: mockUserProfile.id,
      followers_count: 7,
      following_count: 4,
    });
  });
});

afterEach(async () => {
  client.clear();
  jest.restoreAllMocks();
  await wipeOfflineDb();
});

describe('followKeys (TG-62)', () => {
  it('lives under [follows, me], so one prefix persists and invalidates both', () => {
    expect(followKeys.ids()).toEqual(['follows', 'me', 'ids']);
  });

  it('keeps the counters of a person under a key that has her id, and it is still persisted', () => {
    const key = ['follows', 'me', 'counts', mockUserProfile.id];

    expect(isPersistedQuery(key)).toBe(true);
    expect(isPersistedQuery(followKeys.ids())).toBe(true);
  });
});

describe('useFollowingIds (TG-62)', () => {
  it('loads the ids of the followed users', async () => {
    const { result } = await renderHook(() => useFollowingIds(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(['u2', 'u3']));
    expect(client.getQueryData(followKeys.ids())).toEqual(['u2', 'u3']);
    expect(paths()).toEqual(['/api/users/me/following/ids']);
  });

  it('without connection and without data it reads as a network error, not as empty', async () => {
    onlineManager.setOnline(false);
    try {
      const { result } = await renderHook(() => useFollowingIds(), { wrapper });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.error).toMatchObject({ code: 'NETWORK_ERROR' });
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('useFollowingIds with changes still in the outbox (TG-62)', () => {
  const change = (userId: string, following: boolean) => ({
    kind: 'follow.set',
    resourceKey: `user:${userId}`,
    payload: { user_id: userId, following },
    supersede: true,
  });

  it('adds the users whose follow waits in the outbox and takes out the ones whose unfollow waits', async () => {
    await enqueue(mockUserProfile.id, change('u9', true));
    await enqueue(mockUserProfile.id, change('u2', false));

    const { result } = await renderHook(() => useFollowingIds(), { wrapper });

    // The server says [u2, u3]: the read must not undo what the person did and has not been sent.
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect([...result.current.data!].sort()).toEqual(['u3', 'u9']);
  });

  it('does not add a user twice when the server already has him', async () => {
    await enqueue(mockUserProfile.id, change('u2', true));

    const { result } = await renderHook(() => useFollowingIds(), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect([...result.current.data!].sort()).toEqual(['u2', 'u3']);
  });

  it('ignores the changes of another person of the device', async () => {
    await enqueue('another-person', change('u9', true));

    const { result } = await renderHook(() => useFollowingIds(), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect([...result.current.data!].sort()).toEqual(['u2', 'u3']);
  });

  it('is the server as it is when the outbox has no follows', async () => {
    const { result } = await renderHook(() => useFollowingIds(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(['u2', 'u3']));
  });
});

describe('useMyFollowCounts (TG-62)', () => {
  it('reads the counters in the public profile of the session user', async () => {
    const { result } = await renderHook(() => useMyFollowCounts(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual({ followers: 7, following: 4 }));
    expect(paths()).toEqual([`/api/users/${mockUserProfile.id}`]);
  });

  it('keeps them under its own key and leaves the public profiles alone', async () => {
    const { result } = await renderHook(() => useMyFollowCounts(), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    // Under her own id: the counters of another account on the device are not these.
    expect(client.getQueryData(['follows', 'me', 'counts', mockUserProfile.id])).toEqual({
      followers: 7,
      following: 4,
    });
    expect(client.getQueryData(['follows', 'me', 'counts'])).toBeUndefined();
    expect(client.getQueryData(publicUserKeys.one(mockUserProfile.id))).toBeUndefined();
  });

  it('does not ask for anything while the session user is not known', async () => {
    client.removeQueries({ queryKey: currentUserKeys.me() });

    await renderHook(() => useMyFollowCounts(), { wrapper });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
