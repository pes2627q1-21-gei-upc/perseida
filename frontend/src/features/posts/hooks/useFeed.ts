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
import { newClientId, sendOrQueue } from '../../offline/sendOrQueue';
import {
  type CommentPage,
  createFeedPost,
  createPostComment,
  deletePostComment,
  likePost,
  listFeedPosts,
  listPostComments,
  type PostComment,
  type PostLikeResult,
  unlikePost,
} from '../api/feed';
import { deletePost, type Post, type PostImage, type PostPage, updatePost } from '../api/posts';
import { changePosts, postKeys } from './usePosts';

export const feedKeys = {
  feed: () => [...postKeys.all, 'feed'] as const,
  comments: (postId: string) => [...postKeys.all, 'comments', postId] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Immutably updates a single post across all cached pages of the general feed. */
export function patchFeedPost(
  data: InfiniteData<PostPage> | undefined,
  postId: string,
  update: (post: Post) => Post,
): InfiniteData<PostPage> | undefined {
  if (!data) return undefined;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((post) => (post.id === postId ? update(post) : post)),
    })),
  };
}

/** General feed of posts, newest first, paginated by cursor (TG-860). */
export function useFeedPosts() {
  return offlineAware(
    useInfiniteQuery<
      PostPage,
      AppError,
      InfiniteData<PostPage>,
      ReturnType<typeof feedKeys.feed>,
      string | undefined
    >({
      queryKey: feedKeys.feed(),
      queryFn: ({ pageParam }) => listFeedPosts(pageParam),
      initialPageParam: undefined,
      getNextPageParam: (last) => last.next_cursor ?? undefined,
      retry: retryOnceIfTransient,
    }),
  );
}

export interface CreateFeedPostInput {
  text: string;
  eventId?: string;
  image?: PostImage;
  clientId?: string;
}

/**
 * Creates a post in the general feed and invalidates the feed (and the linked event's list).
 * Text-only writes go through the offline outbox (TG-66) and resolve `null` when queued.
 */
export function useCreateFeedPost() {
  const client = useQueryClient();
  return useMutation<Post | null, AppError, CreateFeedPostInput>({
    networkMode: 'always',
    mutationFn: ({ text, eventId, image, clientId }) => {
      const resolvedClientId = clientId ?? newClientId();
      // A photo is not kept in the outbox, which stores JSON: it is sent now or it fails.
      if (image) {
        return createFeedPost(text, { eventId, image, clientId: resolvedClientId });
      }
      return sendOrQueue(
        client,
        {
          kind: 'post.create',
          resourceKey: resolvedClientId,
          payload: eventId
            ? { event_id: eventId, text, client_id: resolvedClientId }
            : { text, client_id: resolvedClientId },
          idempotencyKey: resolvedClientId,
        },
        () => createFeedPost(text, { eventId, clientId: resolvedClientId }),
      );
    },
    onSuccess: (post, variables) => {
      if (post === null) return;
      const tasks = [client.invalidateQueries({ queryKey: feedKeys.feed() })];
      if (variables.eventId) {
        tasks.push(client.invalidateQueries({ queryKey: postKeys.list(variables.eventId) }));
      }
      return Promise.all(tasks);
    },
  });
}

/** Changes the posts of the cached general feed (kept offline). */
export function changeFeedPosts(client: QueryClient, change: (items: Post[]) => Post[]) {
  patchQueryData<InfiniteData<PostPage>>(
    client,
    feedKeys.feed(),
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({ ...page, items: change(page.items) })),
      },
  );
}

/** The lists a post of the feed is in: the feed and, when linked to an event, that of the event. */
function listsOf(post: Post) {
  return post.event ? [feedKeys.feed(), postKeys.list(post.event.id)] : [feedKeys.feed()];
}

/** Changes a post in every cached list it is in. */
function changeEverywhere(client: QueryClient, post: Post, change: (items: Post[]) => Post[]) {
  changeFeedPosts(client, change);
  if (post.event) changePosts(client, post.event.id, change);
}

/** What the outbox keeps of the event of a post: nothing for a post without one. */
function eventOf(post: Post) {
  return post.event ? { event_id: post.event.id } : {};
}

/** Edits an own post from the feed; offline it goes to the outbox and resolves `null` (TG-66). */
export function useUpdateFeedPost() {
  const client = useQueryClient();
  return useMutation<Post | null, AppError, { post: Post; text: string }>({
    networkMode: 'always',
    mutationFn: async ({ post, text }) => {
      const clientUpdatedAt = new Date().toISOString();
      const updated = await sendOrQueue(
        client,
        {
          kind: 'post.update',
          resourceKey: post.id,
          payload: { ...eventOf(post), text, client_updated_at: clientUpdatedAt },
        },
        () => updatePost(post.id, text, clientUpdatedAt),
      );
      if (updated === null) {
        changeEverywhere(client, post, (items) =>
          items.map((item) => (item.id === post.id ? { ...item, text } : item)),
        );
      }
      return updated;
    },
    onSuccess: (updated, { post }) => {
      if (updated === null) return;
      return Promise.all(listsOf(post).map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

/** Deletes an own post from the feed; offline it goes out of the lists at once (TG-66). */
export function useDeleteFeedPost() {
  const client = useQueryClient();
  return useMutation<void | null, AppError, Post>({
    networkMode: 'always',
    mutationFn: async (post) => {
      const clientUpdatedAt = new Date().toISOString();
      const deleted = await sendOrQueue(
        client,
        {
          kind: 'post.delete',
          resourceKey: post.id,
          payload: { ...eventOf(post), client_updated_at: clientUpdatedAt },
        },
        () => deletePost(post.id, clientUpdatedAt),
      );
      if (deleted === null) {
        changeEverywhere(client, post, (items) => items.filter((item) => item.id !== post.id));
      }
      return deleted;
    },
    onSuccess: (deleted, post) => {
      if (deleted === null) return;
      // The deleted post may be the best photo of its event (TG-857).
      const keys = post.event ? [...listsOf(post), postKeys.best(post.event.id)] : listsOf(post);
      return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

export interface ToggleLikeInput {
  postId: string;
  currentlyLiked: boolean;
}

/** Optimistically toggles like on a post, reconciling with server counts or rolling back on error. */
export function useToggleLike() {
  const client = useQueryClient();
  return useMutation<
    PostLikeResult,
    AppError,
    ToggleLikeInput,
    { previousLiked: boolean; previousCount: number } | undefined
  >({
    networkMode: 'always',
    mutationFn: ({ postId, currentlyLiked }) =>
      currentlyLiked ? unlikePost(postId) : likePost(postId),
    onMutate: async ({ postId, currentlyLiked }) => {
      await client.cancelQueries({ queryKey: feedKeys.feed() });
      const before = client.getQueryData<InfiniteData<PostPage>>(feedKeys.feed());
      const current = before?.pages
        .flatMap((page) => page.items)
        .find((post) => post.id === postId);
      client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), (data) =>
        patchFeedPost(data, postId, (post) => ({
          ...post,
          liked_by_me: !currentlyLiked,
          likes_count: Math.max(0, post.likes_count + (currentlyLiked ? -1 : 1)),
        })),
      );
      return current
        ? { previousLiked: current.liked_by_me, previousCount: current.likes_count }
        : undefined;
    },
    onSuccess: (result, { postId }) => {
      client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), (data) =>
        patchFeedPost(data, postId, (post) => ({
          ...post,
          likes_count: result.likes_count,
          liked_by_me: result.liked_by_me,
        })),
      );
    },
    onError: (_error, { postId }, context) => {
      if (context) {
        client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), (data) =>
          patchFeedPost(data, postId, (post) => ({
            ...post,
            liked_by_me: context.previousLiked,
            likes_count: context.previousCount,
          })),
        );
      }
    },
  });
}

/** Paginated comments of an approved post (TG-860). */
export function usePostComments(postId: string, enabled = true) {
  return offlineAware(
    useInfiniteQuery<
      CommentPage,
      AppError,
      InfiniteData<CommentPage>,
      ReturnType<typeof feedKeys.comments>,
      string | undefined
    >({
      queryKey: feedKeys.comments(postId),
      queryFn: ({ pageParam }) => listPostComments(postId, pageParam),
      initialPageParam: undefined,
      getNextPageParam: (last) => last.next_cursor ?? undefined,
      enabled,
      retry: retryOnceIfTransient,
    }),
  );
}

/** Creates a comment on a post, increments its cached comments_count, and refreshes comments. */
export function useCreateComment(postId: string) {
  const client = useQueryClient();
  return useMutation<PostComment, AppError, string>({
    networkMode: 'always',
    mutationFn: (text) => createPostComment(postId, text),
    onSuccess: () => {
      client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), (data) =>
        patchFeedPost(data, postId, (post) => ({
          ...post,
          comments_count: post.comments_count + 1,
        })),
      );
      return client.invalidateQueries({ queryKey: feedKeys.comments(postId) });
    },
  });
}

/** Deletes a comment on a post, decrements its cached comments_count (min 0), and refreshes comments. */
export function useDeleteComment(postId: string) {
  const client = useQueryClient();
  return useMutation<void, AppError, string>({
    networkMode: 'always',
    mutationFn: (commentId) => deletePostComment(postId, commentId),
    onSuccess: () => {
      client.setQueryData<InfiniteData<PostPage>>(feedKeys.feed(), (data) =>
        patchFeedPost(data, postId, (post) => ({
          ...post,
          comments_count: Math.max(0, post.comments_count - 1),
        })),
      );
      return client.invalidateQueries({ queryKey: feedKeys.comments(postId) });
    },
  });
}
