// TG-66 criteria 2, 3 and 4: the writes of the posts without connection go to the outbox.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { enqueue } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { postKeys, useCreatePost, useDeletePost, useUpdatePost } from './usePosts';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The engine has its own tests: here only what the hooks hand it is checked.
jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_ID = mockUserProfile.id;
const POST = makePost(1);
const OTHER = makePost(2);
const listKey = postKeys.list(EVENT_ID);

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const enqueued = () => jest.mocked(enqueue).mock.calls;
const sent = () => fetchSpy.mock.calls.map(([input]) => input as Request);
const cachedItems = () =>
  client
    .getQueryData<{ pages: { items: { id: string; text: string }[] }[] }>(listKey)
    ?.pages.flatMap((page) => page.items);

function failForTheNetwork() {
  answer = () => {
    throw new TypeError('Network request failed');
  };
}

/** `value` is an ISO time with zone taken between `before` and now. */
function expectDeviceTime(value: unknown, before: number) {
  expect(typeof value).toBe('string');
  const time = Date.parse(value as string);
  expect(new Date(time).toISOString()).toBe(value);
  expect(time).toBeGreaterThanOrEqual(before);
  expect(time).toBeLessThanOrEqual(Date.now());
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(listKey, {
    pages: [{ items: [POST, OTHER], next_cursor: null }],
    pageParams: [undefined],
  });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => jsonResponse(POST);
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

describe('useCreatePost without connection (TG-66)', () => {
  it('online, sends the post with a client_id and queues nothing', async () => {
    answer = () => jsonResponse(makePost(3), 201);
    const { result } = await renderHook(() => useCreatePost(EVENT_ID), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ text: 'Es veu Júpiter' });
    });

    const [request] = sent().filter((r) => r.method === 'POST');
    expect(await request!.json()).toEqual({
      text: 'Es veu Júpiter',
      client_id: expect.stringMatching(UUID),
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues a post.create keyed by its client_id and does not add it to the list', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useCreatePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate({ text: 'Es veu Júpiter' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toEqual({
      kind: 'post.create',
      resourceKey: expect.stringMatching(UUID),
      payload: { event_id: EVENT_ID, text: 'Es veu Júpiter', client_id: operation.resourceKey },
      idempotencyKey: operation.resourceKey,
    });
    expect(cachedItems()).toEqual([POST, OTHER]);
    expect(sent()).toHaveLength(0);
  });

  it('online, a post with a photo goes with a client_id too (review de la PR #248)', async () => {
    answer = () => jsonResponse(makePost(3), 201);
    const { result } = await renderHook(() => useCreatePost(EVENT_ID), { wrapper });
    const file = new Blob(['jpeg'], { type: 'image/jpeg' });
    const image = { uri: 'blob:saturn', name: 'saturn.jpg', type: 'image/jpeg', file };

    await act(async () => {
      await result.current.mutateAsync({ text: 'Saturn', image });
    });

    const [request] = sent().filter((r) => r.method === 'POST');
    const form = (await request!.formData()) as unknown as { get(name: string): unknown };
    expect(form.get('client_id')).toEqual(expect.stringMatching(UUID));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, a post with a photo is not queued: it fails so the form keeps it', async () => {
    onlineManager.setOnline(false);
    failForTheNetwork();
    const { result } = await renderHook(() => useCreatePost(EVENT_ID), { wrapper });
    const image = { uri: 'file:///saturn.jpg', name: 'saturn.jpg', type: 'image/jpeg' };

    await act(async () => {
      await expect(result.current.mutateAsync({ text: 'Saturn', image })).rejects.toMatchObject({
        kind: 'network',
      });
    });

    expect(enqueue).not.toHaveBeenCalled();
  });

  it('online, queues it with the same client_id when the call fails for the network', async () => {
    failForTheNetwork();
    const { result } = await renderHook(() => useCreatePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate({ text: 'Es veu Júpiter' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [request] = sent().filter((r) => r.method === 'POST');
    const { client_id: clientId } = await request!.json();
    expect(enqueued()[0]![1]).toEqual({
      kind: 'post.create',
      resourceKey: clientId,
      payload: { event_id: EVENT_ID, text: 'Es veu Júpiter', client_id: clientId },
      idempotencyKey: clientId,
    });
  });
});

describe('useUpdatePost without connection (TG-66)', () => {
  it('online, sends the text with client_updated_at and queues nothing', async () => {
    const before = Date.now();
    const { result } = await renderHook(() => useUpdatePost(EVENT_ID), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ postId: POST.id, text: 'Corregit' });
    });

    const [request] = sent().filter((r) => r.method === 'PATCH');
    const body = await request!.json();
    expect(body).toEqual({ text: 'Corregit', client_updated_at: expect.any(String) });
    expectDeviceTime(body.client_updated_at, before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues a post.update and shows the new text in the list at once', async () => {
    onlineManager.setOnline(false);
    const before = Date.now();
    const { result } = await renderHook(() => useUpdatePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate({ postId: POST.id, text: 'Corregit' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toMatchObject({
      kind: 'post.update',
      resourceKey: POST.id,
      payload: { event_id: EVENT_ID, text: 'Corregit', client_updated_at: expect.any(String) },
    });
    expectDeviceTime(operation.payload.client_updated_at, before);
    expect(cachedItems()).toEqual([{ ...POST, text: 'Corregit' }, OTHER]);
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it when the call fails for the network', async () => {
    failForTheNetwork();
    const { result } = await renderHook(() => useUpdatePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate({ postId: POST.id, text: 'Corregit' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'post.update',
      resourceKey: POST.id,
      payload: { event_id: EVENT_ID, text: 'Corregit', client_updated_at: expect.any(String) },
    });
  });
});

describe('useDeletePost without connection (TG-66)', () => {
  it('online, deletes it with client_updated_at and queues nothing', async () => {
    answer = () => new Response(null, { status: 204 });
    const before = Date.now();
    const { result } = await renderHook(() => useDeletePost(EVENT_ID), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(POST.id);
    });

    const [request] = sent().filter((r) => r.method === 'DELETE');
    const url = new URL(request!.url);
    expect(url.pathname).toBe(`/api/posts/${POST.id}`);
    expectDeviceTime(url.searchParams.get('client_updated_at'), before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues a post.delete and takes it out of the list at once', async () => {
    onlineManager.setOnline(false);
    const before = Date.now();
    const { result } = await renderHook(() => useDeletePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate(POST.id);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toMatchObject({
      kind: 'post.delete',
      resourceKey: POST.id,
      payload: { event_id: EVENT_ID, client_updated_at: expect.any(String) },
    });
    expectDeviceTime(operation.payload.client_updated_at, before);
    expect(cachedItems()).toEqual([OTHER]);
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it when the call fails for the network', async () => {
    failForTheNetwork();
    const { result } = await renderHook(() => useDeletePost(EVENT_ID), { wrapper });

    await act(async () => {
      result.current.mutate(POST.id);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'post.delete',
      resourceKey: POST.id,
      payload: { event_id: EVENT_ID, client_updated_at: expect.any(String) },
    });
  });
});
