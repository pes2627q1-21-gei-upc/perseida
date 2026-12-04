import { queryClient } from '../../shared/api/queryClient';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { createPost, deletePost, type Post, updatePost } from './api/posts';
import { changePosts, postKeys } from './hooks/usePosts';
import { isResource } from '../offline/isResource';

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
  changePosts(queryClient, eventId, (items) =>
    items.map((post) => (post.id === resourceKey ? (current as Post) : post)),
  );
}

/** A stale delete also brings the post back to the list it was taken out of. */
function onStaleDelete(entry: OutboxEntry, current: unknown) {
  onStale(entry, current);
  void queryClient.invalidateQueries({ queryKey: postKeys.list(entry.payload.event_id as string) });
}

/** TG-66: what the outbox kept of the posts is sent with the same API functions. */
export function registerPostExecutors(): void {
  registerExecutor('post.create', {
    send: async ({ payload }) =>
      void (await createPost(
        payload.event_id as string,
        payload.text as string,
        payload.client_id as string,
      )),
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
    invalidates,
    onStale: onStaleDelete,
  });
}
