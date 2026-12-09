// TG-62 (PR 3): the reads of the follows: the ids of the followed ones and the own counters.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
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

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('followKeys (TG-62)', () => {
  it('lives under [follows, me], so one prefix persists and invalidates both', () => {
    expect(followKeys.ids()).toEqual(['follows', 'me', 'ids']);
    expect(followKeys.counts()).toEqual(['follows', 'me', 'counts']);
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
    const { onlineManager } = await import('@tanstack/react-query');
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

describe('useMyFollowCounts (TG-62)', () => {
  it('reads the counters in the public profile of the session user', async () => {
    const { result } = await renderHook(() => useMyFollowCounts(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual({ followers: 7, following: 4 }));
    expect(paths()).toEqual([`/api/users/${mockUserProfile.id}`]);
  });

  it('keeps them under its own key and leaves the public profiles alone', async () => {
    const { result } = await renderHook(() => useMyFollowCounts(), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(client.getQueryData(followKeys.counts())).toEqual({ followers: 7, following: 4 });
    expect(client.getQueryData(publicUserKeys.one(mockUserProfile.id))).toBeUndefined();
  });

  it('does not ask for anything while the session user is not known', async () => {
    client.removeQueries({ queryKey: currentUserKeys.me() });

    await renderHook(() => useMyFollowCounts(), { wrapper });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
