import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { myOuting, otherOuting, outingPage } from '../../../../__mocks__/outings';
import { saveTokens } from '../../auth/tokenStorage';
import { chatKeys } from '../../chat/hooks/useChat';
import {
  outingKeys,
  useCreateOuting,
  useDeleteOuting,
  useJoinOuting,
  useLeaveOuting,
  useOuting,
  useOutings,
  useUpdateOuting,
} from './useOutings';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

function mockFetch(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

const draft = {
  title: 'Perseides',
  description: '',
  starts_at: '2099-08-12T20:00:00Z',
  ends_at: '2099-08-13T02:00:00Z',
  location: { latitude: 42.05, longitude: 0.73 },
};

describe('outingKeys', () => {
  it('keeps every key of the outings under the same root', () => {
    expect(outingKeys.all).toEqual(['outings']);
    expect(outingKeys.list({ mine: true })).toEqual(['outings', 'list', { mine: true }]);
    expect(outingKeys.detail('a')).toEqual(['outings', 'detail', 'a']);
  });
});

describe('useOutings', () => {
  it('loads the outings of the filter', async () => {
    mockFetch(() => jsonResponse(outingPage([myOuting, otherOuting])));

    const { result } = await renderHook(() => useOutings({ mine: true }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages).toEqual([outingPage([myOuting, otherOuting])]);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('asks for the next page with the cursor of the last one (TG-644)', async () => {
    const spy = mockFetch(() => jsonResponse(outingPage([myOuting], 'c1')));
    const { result } = await renderHook(() => useOutings({ mine: true }), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    spy.mockImplementation(async () => jsonResponse(outingPage([otherOuting])));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.data?.pages.flatMap((page) => page.outings)).toEqual([
      myOuting,
      otherOuting,
    ]);
    const second = spy.mock.calls[1][0] as Request;
    expect(new URL(second.url).searchParams.get('cursor')).toBe('c1');
    expect(new URL(second.url).searchParams.get('mine')).toBe('true');
  });

  it('has no next page when the last one comes with a null cursor (TG-644)', async () => {
    mockFetch(() => jsonResponse(outingPage([myOuting], null)));

    const { result } = await renderHook(() => useOutings({}), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hasNextPage).toBe(false);
  });

  it('exposes the AppError of a failure and does not retry a final one', async () => {
    const spy = mockFetch(() => problemResponse(404, 'OUTING_NOT_FOUND'));

    const { result } = await renderHook(() => useOutings({}), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    await waitFor(() => expect(result.current.error).toMatchObject({ code: 'OUTING_NOT_FOUND' }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('retries once a transient failure', async () => {
    const spy = mockFetch(() => problemResponse(503, 'EXTERNAL_UNAVAILABLE'));

    const { result } = await renderHook(() => useOutings({}), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('useOuting', () => {
  it('loads one outing', async () => {
    mockFetch(() => jsonResponse(myOuting));

    const { result } = await renderHook(() => useOuting(myOuting.id), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(myOuting);
  });

  it('does not ask for anything while it is disabled (TG-668)', async () => {
    const spy = mockFetch(() => jsonResponse(myOuting));

    const { result } = await renderHook(() => useOuting(myOuting.id, false), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('mutations refresh the outings', () => {
  const listKey = outingKeys.list({ mine: true });
  const detailKey = outingKeys.detail(myOuting.id);

  beforeEach(() => {
    client.setQueryData(listKey, [myOuting]);
    client.setQueryData(detailKey, myOuting);
  });

  it('creating one invalidates the lists', async () => {
    mockFetch(() => jsonResponse(myOuting, 201));
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(draft);
    });

    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });

  it('editing one invalidates the lists and the detail', async () => {
    mockFetch(() => jsonResponse(myOuting));
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ title: 'Nou' });
    });

    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });

  it('deleting one invalidates the lists', async () => {
    mockFetch(() => new Response(null, { status: 204 }));
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(myOuting.id);
    });

    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });

  it('invalidates nothing when the call fails', async () => {
    mockFetch(() => problemResponse(403, 'OUTING_FORBIDDEN'));
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(myOuting.id).catch(() => undefined);
    });

    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
  });
});

describe('taking part in an outing (TG-668)', () => {
  const detailKey = outingKeys.detail(myOuting.id);
  const roomKey = chatKeys.room(myOuting.id);
  const messagesKey = chatKeys.messages(myOuting.id);

  beforeEach(() => {
    client.setQueryData(outingKeys.list({}), [myOuting]);
    client.setQueryData(detailKey, myOuting);
    client.setQueryData(chatKeys.rooms, []);
    client.setQueryData(roomKey, { id: 'room' });
    client.setQueryData(messagesKey, { pages: [], pageParams: [] });
  });

  it('keeps the room of the chat under a key of its own', () => {
    expect(chatKeys.room('a')).toEqual(['chat', 'room', 'a']);
  });

  it('joining sends the PUT, refreshes the outings and the list of chat rooms', async () => {
    const spy = mockFetch(() => new Response(null, { status: 201 }));
    const { result } = await renderHook(() => useJoinOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync();
    });

    const request = spy.mock.calls[0][0] as Request;
    expect(request.method).toBe('PUT');
    expect(new URL(request.url).pathname).toBe(`/api/outings/${myOuting.id}/participation`);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(outingKeys.list({}))?.isInvalidated).toBe(true);
    expect(client.getQueryState(chatKeys.rooms)?.isInvalidated).toBe(true);
  });

  it('leaving sends the DELETE, refreshes the outings and forgets the room of its chat', async () => {
    const spy = mockFetch(() => new Response(null, { status: 204 }));
    const { result } = await renderHook(() => useLeaveOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync();
    });

    const request = spy.mock.calls[0][0] as Request;
    expect(request.method).toBe('DELETE');
    expect(new URL(request.url).pathname).toBe(`/api/outings/${myOuting.id}/participation`);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(chatKeys.rooms)?.isInvalidated).toBe(true);
    expect(client.getQueryData(roomKey)).toBeUndefined();
    expect(client.getQueryData(messagesKey)).toBeUndefined();
  });

  it('a failed join leaves everything as it was', async () => {
    mockFetch(() => problemResponse(404, 'OUTING_NOT_FOUND'));
    const { result } = await renderHook(() => useJoinOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });

    await waitFor(() => expect(result.current.error).toMatchObject({ code: 'OUTING_NOT_FOUND' }));
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(false);
  });

  it('a failed leave keeps the room of the chat', async () => {
    mockFetch(() => problemResponse(409, 'OUTING_AUTHOR_CANNOT_LEAVE'));
    const { result } = await renderHook(() => useLeaveOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });

    await waitFor(() =>
      expect(result.current.error).toMatchObject({ code: 'OUTING_AUTHOR_CANNOT_LEAVE' }),
    );
    expect(client.getQueryData(roomKey)).toEqual({ id: 'room' });
  });
});
