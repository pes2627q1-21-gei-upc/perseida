// TG-62 (PR 5): the list of followers or followed of a user, one page per cursor.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { saveTokens } from '../../auth/tokenStorage';
import { followKeys } from './followKeys';
import { useFollowList } from './useFollowList';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const user = (id: string) => ({
  id,
  display_name: `Nom ${id}`,
  avatar_url: null,
  followed_at: '2026-12-01T10:00:00Z',
  is_following: false,
});

/** Three pages: no cursor -> a, b (cursor c2); c2 -> c (cursor c3); c3 -> d (last). */
const PAGES: Record<string, { items: ReturnType<typeof user>[]; next_cursor: string | null }> = {
  '': { items: [user('a'), user('b')], next_cursor: 'c2' },
  c2: { items: [user('c')], next_cursor: 'c3' },
  c3: { items: [user('d')], next_cursor: null },
};

let client: QueryClient;
let fetchSpy: jest.SpyInstance;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const requests = () =>
  fetchSpy.mock.calls.map(([input]) => {
    const url = new URL((input as Request).url);
    return `${url.pathname}?${url.searchParams.get('cursor') ?? ''}`;
  });

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL((input as Request).url);
    return jsonResponse(PAGES[url.searchParams.get('cursor') ?? '']);
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('followKeys.list (TG-62)', () => {
  it('is [follows, list, kind, userId]: apart from the own follows, which persist', () => {
    expect(followKeys.list('followers', 'u1')).toEqual(['follows', 'list', 'followers', 'u1']);
    expect(followKeys.list('following', 'u1')).toEqual(['follows', 'list', 'following', 'u1']);
  });
});

describe('useFollowList (TG-62)', () => {
  it('loads the first page of the followers of the user, with the cache under its key', async () => {
    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });

    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b']));
    expect(requests()).toEqual(['/api/users/u1/followers?']);
    expect(client.getQueryData(followKeys.list('followers', 'u1'))).toBeDefined();
    expect(result.current.hasNextPage).toBe(true);
    expect(result.current.isFetchingNextPage).toBe(false);
  });

  it('reads the followed from /following', async () => {
    const { result } = await renderHook(() => useFollowList('following', 'u1'), { wrapper });

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(requests()).toEqual(['/api/users/u1/following?']);
  });

  it('is empty (and not an error) while nothing has arrived', async () => {
    fetchSpy.mockImplementation(() => new Promise(() => undefined));

    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });

    expect(result.current.items).toEqual([]);
    expect(result.current.isPending).toBe(true);
    expect(result.current.isError).toBe(false);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('asks for the next page with the cursor of the last one and appends it, flattened', async () => {
    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    expect(requests()).toEqual(['/api/users/u1/followers?', '/api/users/u1/followers?c2']);
    // The page is waited for: under load the request may end before the page is shown.
    await waitFor(() =>
      expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c']),
    );
    expect(result.current.hasNextPage).toBe(true);
  });

  it('has no next page when the cursor is null', async () => {
    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => void (await result.current.fetchNextPage()));
    // Each page is waited for: under load the second request may start before the first is shown.
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    await act(async () => void (await result.current.fetchNextPage()));
    await waitFor(() => expect(result.current.items).toHaveLength(4));

    expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('says it is fetching the next page while it arrives', async () => {
    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    let release!: (response: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );

    await act(async () => {
      void result.current.fetchNextPage();
    });
    await waitFor(() => expect(result.current.isFetchingNextPage).toBe(true));
    expect(result.current.items).toHaveLength(2);

    await act(async () => release(jsonResponse(PAGES.c2)));
    await waitFor(() => expect(result.current.isFetchingNextPage).toBe(false));
    expect(result.current.items).toHaveLength(3);
  });

  it('keeps the followers and the followed of the same user apart', async () => {
    const followers = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    const following = await renderHook(() => useFollowList('following', 'u1'), { wrapper });

    await waitFor(() => expect(followers.result.current.items).toHaveLength(2));
    await waitFor(() => expect(following.result.current.items).toHaveLength(2));
    expect(client.getQueryData(followKeys.list('followers', 'u1'))).toBeDefined();
    expect(client.getQueryData(followKeys.list('following', 'u1'))).toBeDefined();
    expect(requests().sort()).toEqual(['/api/users/u1/followers?', '/api/users/u1/following?']);
  });

  it('reports a failure of the first page as an error with its code', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));

    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'USER_NOT_FOUND', retryable: false });
    expect(result.current.items).toEqual([]);
  });

  it('retries once when the error is transient, and not when it is final', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(503, 'SESSION_UNAVAILABLE'));
    const transient = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    await waitFor(() => expect(transient.result.current.isError).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockClear();
    fetchSpy.mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));
    const final = await renderHook(() => useFollowList('followers', 'u2'), { wrapper });
    await waitFor(() => expect(final.result.current.isError).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('without connection and without data it reads as a network error, not as an empty list', async () => {
    onlineManager.setOnline(false);

    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ kind: 'network' });
    expect(result.current.isPending).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('can be asked again after a failure', async () => {
    fetchSpy.mockImplementationOnce(async () => problemResponse(404, 'USER_NOT_FOUND'));
    const { result } = await renderHook(() => useFollowList('followers', 'u1'), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));

    await act(async () => void (await result.current.refetch()));

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.isError).toBe(false);
  });
});
