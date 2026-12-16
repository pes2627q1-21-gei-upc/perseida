import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import { patchQueryData } from '../../../shared/api/patchQueryData';
import type { AppError } from '../../../shared/errors';
import { newClientId, sendOrQueue, whenSent } from '../../offline/sendOrQueue';
import {
  type Post,
  type PostPage,
  createPost,
  deletePost,
  listEventPosts,
  type PostImage,
  updatePost,
} from '../api/posts';

export const postKeys = {
  all: ['posts'] as const,
  list: (eventId: string) => [...postKeys.all, 'list', eventId] as const,
  /** The most voted photo of the event (TG-67). */
  best: (eventId: string) => [...postKeys.all, 'best', eventId] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Posts of an event, newest first, one page per cursor (TG-628 criterion 2). Online only. */
export function useEventPosts(eventId: string) {
  return offlineAware(
    useInfiniteQuery<
      PostPage,
      AppError,
      { pages: PostPage[]; pageParams: (string | undefined)[] },
      ReturnType<typeof postKeys.list>,
      string | undefined
    >({
      queryKey: postKeys.list(eventId),
      queryFn: ({ pageParam }) => listEventPosts(eventId, pageParam),
      initialPageParam: undefined,
      getNextPageParam: (last) => last.next_cursor ?? undefined,
      retry: retryOnceIfTransient,
    }),
  );
}

/** After a change the list of the event is fetched again: the server decides the order. */
function useInvalidateEventPosts(eventId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: postKeys.list(eventId) });
}

/** Changes the posts of the cached list of the event (TG-66, kept offline). */
export function changePosts(
  client: QueryClient,
  eventId: string,
  change: (items: Post[]) => Post[],
) {
  patchQueryData<InfiniteData<PostPage>>(
    client,
    postKeys.list(eventId),
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({ ...page, items: change(page.items) })),
      },
  );
}

/**
 * The writes go to the API with connection and to the outbox without it (TG-66): then they
 * resolve null. Kept offline, a new post is not shown until it is sent: the server decides the
 * order.
 */
export function useCreatePost(eventId: string) {
  const client = useQueryClient();
  const invalidate = useInvalidateEventPosts(eventId);
  return useMutation<Post | null, AppError, { text: string; image?: PostImage }>({
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: ({ text, image }) => {
      const clientId = newClientId();
      // A photo is not kept in the outbox, which stores JSON: it is sent now or it fails.
      if (image) return createPost(eventId, text, image, clientId);
      return sendOrQueue(
        client,
        {
          kind: 'post.create',
          resourceKey: clientId,
          payload: { event_id: eventId, text, client_id: clientId },
          idempotencyKey: clientId,
        },
        () => createPost(eventId, text, undefined, clientId),
      );
    },
    onSuccess: whenSent(invalidate),
  });
}

/** Kept offline, the new text shows in the list at once. */
export function useUpdatePost(eventId: string) {
  const client = useQueryClient();
  const invalidate = useInvalidateEventPosts(eventId);
  return useMutation<Post | null, AppError, { postId: string; text: string }>({
    networkMode: 'always',
    mutationFn: async ({ postId, text }) => {
      const clientUpdatedAt = new Date().toISOString();
      const updated = await sendOrQueue(
        client,
        {
          kind: 'post.update',
          resourceKey: postId,
          payload: { event_id: eventId, text, client_updated_at: clientUpdatedAt },
        },
        () => updatePost(postId, text, clientUpdatedAt),
      );
      if (updated === null) {
        changePosts(client, eventId, (items) =>
          items.map((post) => (post.id === postId ? { ...post, text } : post)),
        );
      }
      return updated;
    },
    onSuccess: whenSent(invalidate),
  });
}

/** Kept offline, the post goes out of the list at once. */
export function useDeletePost(eventId: string) {
  const client = useQueryClient();
  const invalidate = useInvalidateEventPosts(eventId);
  return useMutation<void | null, AppError, string>({
    networkMode: 'always',
    mutationFn: async (postId) => {
      const clientUpdatedAt = new Date().toISOString();
      const deleted = await sendOrQueue(
        client,
        {
          kind: 'post.delete',
          resourceKey: postId,
          payload: { event_id: eventId, client_updated_at: clientUpdatedAt },
        },
        () => deletePost(postId, clientUpdatedAt),
      );
      if (deleted === null)
        changePosts(client, eventId, (items) => items.filter((post) => post.id !== postId));
      return deleted;
    },
    // The deleted post may be the best photo of the event (review of PR #286).
    onSuccess: whenSent(() =>
      Promise.all([invalidate(), client.invalidateQueries({ queryKey: postKeys.best(eventId) })]),
    ),
  });
}
