import { queryClient } from '../../shared/api/queryClient';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { isResource } from '../offline/isResource';
import { createFeedPost } from './api/feed';
import { createPost, deletePost, type Post, updatePost } from './api/posts';
import { feedKeys } from './hooks/useFeed';
import { changePosts, postKeys } from './hooks/usePosts';

/** Like the hooks: after a change the list of the posts of the event is stale. */
const invalidates = ({ payload }: OutboxEntry) => [postKeys.list(payload.event_id as string)];

/**
 * After a STALE_WRITE, the list of the event shows the post as it is now on the server; without
 * one in the answer, the list is read again.
 */
function onStale({ resourceKey, payload }: OutboxEntry, current: unknown) {
  const eventId = payload.event_id as string;
  if (!isResource(current)) {
    void queryClient.invalidateQueries({ queryKey: postKeys.list(eventId) });
    return;
  }
  replacePost(eventId, resourceKey, current);
}

/** Puts the post as it is now on the server in the list of its event. */
function replacePost(eventId: string, resourceKey: string | null, current: unknown) {
  changePosts(queryClient, eventId, (items) =>
    items.map((post) => (post.id === resourceKey ? (current as Post) : post)),
  );
}

/** A stale delete also brings the post back to the list it was taken out of: read it again. */
function onStaleDelete({ resourceKey, payload }: OutboxEntry, current: unknown) {
  const eventId = payload.event_id as string;
  if (isResource(current)) replacePost(eventId, resourceKey, current);
  void queryClient.invalidateQueries({ queryKey: postKeys.list(eventId) });
}

/** TG-66: what the outbox kept of the posts is sent with the same API functions. */
export function registerPostExecutors(): void {
  registerExecutor('post.create', {
    send: async ({ payload }) => {
      const eventId = payload.event_id as string | undefined;
      if (eventId) {
        await createPost(eventId, payload.text as string, undefined, payload.client_id as string);
      } else {
        await createFeedPost(payload.text as string, { clientId: payload.client_id as string });
      }
    },
    invalidates: ({ payload }) => {
      const eventId = payload.event_id as string | undefined;
      return eventId ? [postKeys.list(eventId), feedKeys.feed()] : [feedKeys.feed()];
    },
  });
  registerExecutor('post.update', {
    send: async ({ resourceKey, payload }) =>
      void (await updatePost(
        resourceKey!,
        payload.text as string,
        payload.client_updated_at as string,
      )),
    invalidates,
    onStale,
  });
  registerExecutor('post.delete', {
    send: ({ resourceKey, payload }) =>
      deletePost(resourceKey!, payload.client_updated_at as string),
    // The deleted post may be the best photo of the event (TG-857).
    invalidates: (entry) => [
      ...invalidates(entry),
      postKeys.best(entry.payload.event_id as string),
    ],
    onStale: onStaleDelete,
  });
}
