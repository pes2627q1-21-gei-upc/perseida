import { queryClient } from '../../shared/api/queryClient';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { isResource } from '../offline/isResource';
import { createFeedPost } from './api/feed';
import { createPost, deletePost, type Post, updatePost } from './api/posts';
import { changeFeedPosts, feedKeys } from './hooks/useFeed';
import { changePosts, postKeys } from './hooks/usePosts';

/** The event of the post kept, if it has one: a post of the feed may have none (TG-860). */
const eventOf = ({ payload }: OutboxEntry) => payload.event_id as string | undefined;

/** Like the hooks: after a change the feed and the list of the event are stale. */
const invalidates = (entry: OutboxEntry) => {
  const eventId = eventOf(entry);
  return eventId ? [postKeys.list(eventId), feedKeys.feed()] : [feedKeys.feed()];
};

/** Puts the post as it is now on the server in the lists it is in. */
function replacePost(entry: OutboxEntry, current: unknown) {
  const replace = (items: Post[]) =>
    items.map((post) => (post.id === entry.resourceKey ? (current as Post) : post));
  const eventId = eventOf(entry);
  if (eventId) changePosts(queryClient, eventId, replace);
  changeFeedPosts(queryClient, replace);
}

const readAgain = (entry: OutboxEntry) =>
  invalidates(entry).forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));

/**
 * After a STALE_WRITE, the lists show the post as it is now on the server; without one in the
 * answer, they are read again.
 */
function onStale(entry: OutboxEntry, current: unknown) {
  if (!isResource(current)) {
    readAgain(entry);
    return;
  }
  replacePost(entry, current);
}

/** A stale delete also brings the post back to the lists it was taken out of: read them again. */
function onStaleDelete(entry: OutboxEntry, current: unknown) {
  if (isResource(current)) replacePost(entry, current);
  readAgain(entry);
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
    invalidates,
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
    invalidates: (entry) => {
      const eventId = eventOf(entry);
      return eventId ? [...invalidates(entry), postKeys.best(eventId)] : invalidates(entry);
    },
    onStale: onStaleDelete,
  });
}
