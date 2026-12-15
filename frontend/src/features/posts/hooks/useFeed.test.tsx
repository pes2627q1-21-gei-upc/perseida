import {
  type InfiniteData,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { commentPage, EVENT_ID, makeComment, makePost } from '../../../../__mocks__/posts';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import { enqueue } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import * as sendOrQueueModule from '../../offline/sendOrQueue';
import type { PostPage } from '../api/posts';
import {
  feedKeys,
  patchFeedPost,
  useCreateComment,
  useCreateFeedPost,
  useDeleteComment,
  useDeleteFeedPost,
  useFeedPosts,
  usePostComments,
  useToggleLike,
  useUpdateFeedPost,
} from './useFeed';
import { postKeys } from './usePosts';

// SecureStore is native: an in-memory store stands in for the device keychain.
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPLICIT_CLIENT_ID = '0b9c6f3e-6c1d-4a39-9d55-1f2a3b4c5d6e';
const POST_1 = makePost(1);
const POST_2 = makePost(2);
const COMMENT_1 = makeComment(1, { post_id: POST_1.id });
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

interface Call {
  method: string;
  url: URL;
  auth: string | null;
  body: unknown;
}

/** Records every request and answers with `respond`. */
function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call: Call = {
      method: request.method,
      url: new URL(request.url),
      auth: request.headers.get('authorization'),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

function seedFeedCache(items: ReturnType<typeof makePost>[]) {
  client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), {
    pages: [{ items, next_cursor: null }],
    pageParams: [undefined],
  });
}

function readFeedItems(): PostPage['items'] {
  const data = client.getQueryData<InfiniteData<PostPage>>(feedKeys.feed());
  return data?.pages.flatMap((page) => page.items) ?? [];
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('feedKeys', () => {
  it('centralises the query keys of the general feed and comments', () => {
    expect(feedKeys.feed()).toEqual(['posts', 'feed']);
    expect(feedKeys.comments(POST_1.id)).toEqual(['posts', 'comments', POST_1.id]);
  });
});

describe('patchFeedPost', () => {
  it('returns undefined when cached data is undefined', () => {
    expect(patchFeedPost(undefined, POST_1.id, (post) => post)).toBeUndefined();
  });

  it('updates only the matching post across pages without mutating the original', () => {
    const initial: InfiniteData<PostPage> = {
      pages: [
        { items: [POST_1], next_cursor: 'c1' },
        { items: [POST_2], next_cursor: null },
      ],
      pageParams: [undefined, 'c1'],
    };

    const updated = patchFeedPost(initial, POST_2.id, (post) => ({
      ...post,
      likes_count: 5,
      liked_by_me: true,
    }));

    expect(updated?.pages[0]?.items[0]).toEqual(POST_1);
    expect(updated?.pages[1]?.items[0]).toMatchObject({
      id: POST_2.id,
      likes_count: 5,
      liked_by_me: true,
    });
    expect(initial.pages[1]?.items[0]?.likes_count).toBe(0);
  });
});

describe('useFeedPosts', () => {
  it('lists feed posts with pagination via cursor', async () => {
    const calls = mockFetch(({ url }) =>
      url.searchParams.get('cursor') === 'c1'
        ? jsonResponse({ items: [POST_2], next_cursor: null })
        : jsonResponse({ items: [POST_1], next_cursor: 'c1' }),
    );

    const { result } = await renderHook(() => useFeedPosts(), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.data?.pages.flatMap((page) => page.items)).toEqual([POST_1, POST_2]);
    expect(calls[0]?.url.pathname).toBe('/api/posts');
    expect(calls[0]?.auth).toBe('Bearer access-1');
    expect(calls[1]?.url.searchParams.get('cursor')).toBe('c1');
    expect(result.current.hasNextPage).toBe(false);
  });

  it('does not retry a final error and exposes AppError', async () => {
    const calls = mockFetch(() => problemResponse(403, 'ACCOUNT_SUSPENDED'));

    const { result } = await renderHook(() => useFeedPosts(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error?.code).toBe('ACCOUNT_SUSPENDED');
    expect(calls).toHaveLength(1);
  });

  it('retries a transient error once', async () => {
    const calls = mockFetch(() => problemResponse(503, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => useFeedPosts(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toHaveLength(2);
  });
});

describe('useCreateFeedPost', () => {
  it('creates a general feed post without eventId via sendOrQueue and invalidates only feedKeys.feed()', async () => {
    const created = makePost(3, { text: 'Via Làctia' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const sendOrQueueSpy = jest.spyOn(sendOrQueueModule, 'sendOrQueue');

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ text: 'Via Làctia' });
    });

    expect(sendOrQueueSpy).toHaveBeenCalledTimes(1);
    const [, operation] = sendOrQueueSpy.mock.calls[0]!;
    expect(operation).toEqual({
      kind: 'post.create',
      resourceKey: expect.stringMatching(UUID),
      idempotencyKey: operation.resourceKey,
      payload: { text: 'Via Làctia', client_id: operation.resourceKey },
    });
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/api/posts');
    expect(calls[0]?.body).toEqual({ text: 'Via Làctia', client_id: operation.resourceKey });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: feedKeys.feed() });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: postKeys.list(EVENT_ID) });
  });

  it('creates an event-linked feed post via sendOrQueue and invalidates both feed and event post list', async () => {
    const created = makePost(4, { text: 'Eclipsi' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const sendOrQueueSpy = jest.spyOn(sendOrQueueModule, 'sendOrQueue');

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ text: 'Eclipsi', eventId: EVENT_ID });
    });

    expect(sendOrQueueSpy).toHaveBeenCalledTimes(1);
    const [, operation] = sendOrQueueSpy.mock.calls[0]!;
    expect(operation).toEqual({
      kind: 'post.create',
      resourceKey: expect.stringMatching(UUID),
      idempotencyKey: operation.resourceKey,
      payload: { event_id: EVENT_ID, text: 'Eclipsi', client_id: operation.resourceKey },
    });
    expect(calls[0]?.body).toEqual({
      text: 'Eclipsi',
      event_id: EVENT_ID,
      client_id: operation.resourceKey,
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: feedKeys.feed() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: postKeys.list(EVENT_ID) });
  });

  it('queues a text-only post when offline, resolves null, and does not invalidate queries', async () => {
    onlineManager.setOnline(false);
    const calls = mockFetch(() => jsonResponse(makePost(3), 201));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    let created: unknown = 'not-settled';
    await act(async () => {
      created = await result.current.mutateAsync({ text: 'Via Làctia' });
    });

    expect(created).toBeNull();
    expect(enqueue).toHaveBeenCalledTimes(1);
    const [userId, operation] = jest.mocked(enqueue).mock.calls[0]!;
    expect(userId).toBe(mockUserProfile.id);
    expect(operation).toEqual({
      kind: 'post.create',
      resourceKey: expect.stringMatching(UUID),
      idempotencyKey: operation.resourceKey,
      payload: { text: 'Via Làctia', client_id: operation.resourceKey },
    });
    expect(calls).toHaveLength(0);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('includes event_id in the queued post.create payload when offline with an eventId', async () => {
    onlineManager.setOnline(false);
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    let created: unknown = 'not-settled';
    await act(async () => {
      created = await result.current.mutateAsync({ text: 'Eclipsi', eventId: EVENT_ID });
    });

    expect(created).toBeNull();
    expect(enqueue).toHaveBeenCalledTimes(1);
    const [, operation] = jest.mocked(enqueue).mock.calls[0]!;
    expect(operation).toEqual({
      kind: 'post.create',
      resourceKey: expect.stringMatching(UUID),
      idempotencyKey: operation.resourceKey,
      payload: { event_id: EVENT_ID, text: 'Eclipsi', client_id: operation.resourceKey },
    });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('reuses an explicit clientId instead of generating a new one', async () => {
    const created = makePost(3, { text: 'Via Làctia' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const sendOrQueueSpy = jest.spyOn(sendOrQueueModule, 'sendOrQueue');

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ text: 'Via Làctia', clientId: EXPLICIT_CLIENT_ID });
    });

    expect(sendOrQueueSpy).toHaveBeenCalledWith(
      client,
      {
        kind: 'post.create',
        resourceKey: EXPLICIT_CLIENT_ID,
        idempotencyKey: EXPLICIT_CLIENT_ID,
        payload: { text: 'Via Làctia', client_id: EXPLICIT_CLIENT_ID },
      },
      expect.any(Function),
    );
    expect(calls[0]?.body).toEqual({ text: 'Via Làctia', client_id: EXPLICIT_CLIENT_ID });
  });

  it('sends a post with an image directly via createFeedPost without sendOrQueue and invalidates queries', async () => {
    const created = makePost(5, { text: 'Saturn' });
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(created, 201));
    const sendOrQueueSpy = jest.spyOn(sendOrQueueModule, 'sendOrQueue');
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const file = new Blob(['jpeg'], { type: 'image/jpeg' });
    const image = { uri: 'blob:saturn', name: 'saturn.jpg', type: 'image/jpeg', file };

    const { result } = await renderHook(() => useCreateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        text: 'Saturn',
        eventId: EVENT_ID,
        image,
        clientId: EXPLICIT_CLIENT_ID,
      });
    });

    expect(sendOrQueueSpy).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    const [request] = fetchSpy.mock.calls[0] as [Request];
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/posts');
    const form = (await request.formData()) as unknown as { get(name: string): unknown };
    expect(form.get('text')).toBe('Saturn');
    expect(form.get('event_id')).toBe(EVENT_ID);
    expect(form.get('client_id')).toBe(EXPLICIT_CLIENT_ID);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: feedKeys.feed() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: postKeys.list(EVENT_ID) });
  });
});

describe('useToggleLike', () => {
  it('optimistically likes a post and reconciles with the server count on success', async () => {
    seedFeedCache([makePost(1, { likes_count: 2, liked_by_me: false })]);
    let resolveResponse!: (res: Response) => void;
    const calls = mockFetch(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        }),
    );

    const { result } = await renderHook(() => useToggleLike(), { wrapper });
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({ postId: POST_1.id, currentlyLiked: false });
      await Promise.resolve();
    });

    // Optimistic state before the server responds.
    await waitFor(() =>
      expect(readFeedItems()[0]).toMatchObject({ likes_count: 3, liked_by_me: true }),
    );
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe(`/api/posts/${POST_1.id}/like`);

    // Server returns an authoritative count (e.g. another user liked concurrently).
    await act(async () => {
      resolveResponse(jsonResponse({ likes_count: 5, liked_by_me: true }));
      await pending;
    });

    expect(readFeedItems()[0]).toMatchObject({ likes_count: 5, liked_by_me: true });
  });

  it('optimistically unlikes a post clamping likes_count at 0 and reconciles on success', async () => {
    seedFeedCache([makePost(1, { likes_count: 0, liked_by_me: true })]);
    const calls = mockFetch(() => jsonResponse({ likes_count: 0, liked_by_me: false }));

    const { result } = await renderHook(() => useToggleLike(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ postId: POST_1.id, currentlyLiked: true });
    });

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe(`/api/posts/${POST_1.id}/like`);
    expect(readFeedItems()[0]).toMatchObject({ likes_count: 0, liked_by_me: false });
  });

  it('rolls back the optimistic update when the server rejects', async () => {
    seedFeedCache([makePost(1, { likes_count: 4, liked_by_me: false })]);
    mockFetch(() => problemResponse(500, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => useToggleLike(), { wrapper });
    let error: unknown;
    await act(async () => {
      error = await result.current
        .mutateAsync({ postId: POST_1.id, currentlyLiked: false })
        .catch((e: unknown) => e);
    });

    expect(error).toBeInstanceOf(AppError);
    expect(readFeedItems()[0]).toMatchObject({ likes_count: 4, liked_by_me: false });
  });

  it('rolls back only the failed post without altering sibling posts', async () => {
    seedFeedCache([
      makePost(1, { likes_count: 1, liked_by_me: true }),
      makePost(2, { likes_count: 4, liked_by_me: false }),
    ]);
    mockFetch(() => problemResponse(500, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => useToggleLike(), { wrapper });
    let error: unknown;
    await act(async () => {
      error = await result.current
        .mutateAsync({ postId: POST_2.id, currentlyLiked: false })
        .catch((e: unknown) => e);
    });

    expect(error).toBeInstanceOf(AppError);
    expect(readFeedItems()[0]).toMatchObject({ id: POST_1.id, likes_count: 1, liked_by_me: true });
    expect(readFeedItems()[1]).toMatchObject({ id: POST_2.id, likes_count: 4, liked_by_me: false });
  });

  it('handles an empty/undefined feed cache without throwing on rollback', async () => {
    mockFetch(() => problemResponse(500, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => useToggleLike(), { wrapper });
    let error: unknown;
    await act(async () => {
      error = await result.current
        .mutateAsync({ postId: POST_1.id, currentlyLiked: false })
        .catch((e: unknown) => e);
    });

    expect(error).toBeInstanceOf(AppError);
    expect(client.getQueryData(feedKeys.feed())).toBeUndefined();
  });
});

describe('usePostComments', () => {
  it('fetches paginated comments when enabled', async () => {
    const comment2 = makeComment(2, { post_id: POST_1.id });
    const calls = mockFetch(({ url }) =>
      url.searchParams.get('cursor') === 'c2'
        ? jsonResponse(commentPage([comment2], null))
        : jsonResponse(commentPage([COMMENT_1], 'c2')),
    );

    const { result } = await renderHook(() => usePostComments(POST_1.id), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.data?.pages.flatMap((page) => page.items)).toEqual([COMMENT_1, comment2]);
    expect(calls[0]?.url.pathname).toBe(`/api/posts/${POST_1.id}/comments`);
    expect(calls[1]?.url.searchParams.get('cursor')).toBe('c2');
  });

  it('does not fetch when enabled is false', async () => {
    const calls = mockFetch(() => jsonResponse(commentPage([COMMENT_1])));

    const { result } = await renderHook(() => usePostComments(POST_1.id, false), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(calls).toHaveLength(0);
  });

  it('retries a transient error once', async () => {
    const calls = mockFetch(() => problemResponse(503, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => usePostComments(POST_1.id), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toHaveLength(2);
  });
});

describe('useCreateComment and useDeleteComment', () => {
  it('creates a comment, increments comments_count in the feed cache, and invalidates comments', async () => {
    seedFeedCache([makePost(1, { comments_count: 2 })]);
    const calls = mockFetch(() => jsonResponse(COMMENT_1, 201));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useCreateComment(POST_1.id), { wrapper });
    await act(async () => {
      await result.current.mutateAsync('Gran foto!');
    });

    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe(`/api/posts/${POST_1.id}/comments`);
    expect(calls[0]?.body).toEqual({ text: 'Gran foto!' });
    expect(readFeedItems()[0]?.comments_count).toBe(3);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: feedKeys.comments(POST_1.id) });
  });

  it('deletes a comment, decrements comments_count (minimum 0), and invalidates comments', async () => {
    seedFeedCache([makePost(1, { comments_count: 1 }), makePost(2, { comments_count: 0 })]);
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useDeleteComment(POST_1.id), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(COMMENT_1.id);
    });

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe(`/api/posts/${POST_1.id}/comments/${COMMENT_1.id}`);
    expect(readFeedItems()[0]?.comments_count).toBe(0);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: feedKeys.comments(POST_1.id) });

    // Deleting again when comments_count is already 0 keeps it clamped at 0.
    await act(async () => {
      await result.current.mutateAsync(COMMENT_1.id);
    });
    expect(readFeedItems()[0]?.comments_count).toBe(0);
  });
});

describe('edit and delete of an own post from the feed (TG-860, task #910)', () => {
  const EVENT = { id: EVENT_ID, title: 'Perseids' };
  const LINKED = makePost(1, { event: EVENT });
  const invalidatedKeys = (spy: jest.SpyInstance) =>
    spy.mock.calls.map(([filters]) => (filters as { queryKey: unknown }).queryKey);

  it('sends the new text and reads again the feed and the list of its event', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(1, { text: 'Nou' })));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useUpdateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ post: LINKED, text: 'Nou' });
    });

    expect(calls[0]!.method).toBe('PATCH');
    expect(calls[0]!.url.pathname).toBe(`/api/posts/${LINKED.id}`);
    expect(calls[0]!.body).toMatchObject({ text: 'Nou' });
    expect(invalidatedKeys(invalidate)).toEqual([feedKeys.feed(), postKeys.list(EVENT_ID)]);
  });

  it('reads again only the feed after editing a post without event', async () => {
    mockFetch(() => jsonResponse(POST_1));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useUpdateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ post: POST_1, text: 'Nou' });
    });

    expect(invalidatedKeys(invalidate)).toEqual([feedKeys.feed()]);
  });

  it('queues the edit when offline and shows the new text in the feed', async () => {
    onlineManager.setOnline(false);
    seedFeedCache([POST_1, POST_2]);

    const { result } = await renderHook(() => useUpdateFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ post: POST_1, text: 'Sense xarxa' });
    });

    const [, operation] = jest.mocked(enqueue).mock.calls[0]!;
    expect(operation).toEqual({
      kind: 'post.update',
      resourceKey: POST_1.id,
      payload: { text: 'Sense xarxa', client_updated_at: expect.any(String) },
    });
    expect(readFeedItems().map((post) => post.text)).toEqual(['Sense xarxa', POST_2.text]);
  });

  it('deletes the post and reads again the feed, the event list and its best photo', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { result } = await renderHook(() => useDeleteFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(LINKED);
    });

    expect(calls[0]!.method).toBe('DELETE');
    expect(calls[0]!.url.pathname).toBe(`/api/posts/${LINKED.id}`);
    expect(calls[0]!.url.searchParams.get('client_updated_at')).not.toBeNull();
    expect(invalidatedKeys(invalidate)).toEqual([
      feedKeys.feed(),
      postKeys.list(EVENT_ID),
      postKeys.best(EVENT_ID),
    ]);
  });

  it('queues the delete when offline and takes the post out of the feed', async () => {
    onlineManager.setOnline(false);
    seedFeedCache([LINKED, POST_2]);

    const { result } = await renderHook(() => useDeleteFeedPost(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(LINKED);
    });

    const [, operation] = jest.mocked(enqueue).mock.calls[0]!;
    expect(operation).toEqual({
      kind: 'post.delete',
      resourceKey: LINKED.id,
      payload: { event_id: EVENT_ID, client_updated_at: expect.any(String) },
    });
    expect(readFeedItems().map((post) => post.id)).toEqual([POST_2.id]);
  });
});
