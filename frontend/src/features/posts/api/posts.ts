import { File } from 'expo-file-system';

import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import { authHeaders } from '../../auth/authHeaders';

export type Post = components['schemas']['PostResponse'];
export type PostPage = components['schemas']['PostPageResponse'];

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

// Every posts endpoint needs a session (TG-628 criterion 5): see authHeaders.

/** One page of the posts of an event, newest first. `cursor` is the `next_cursor` of the previous page. */
export async function listEventPosts(eventId: string, cursor?: string): Promise<PostPage> {
  const { data, response } = await api.GET('/api/events/{event_id}/posts', {
    params: { path: { event_id: eventId }, query: cursor ? { cursor } : {} },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

/** A photo picked to go with a new post (TG-96). `file` only exists on the web. */
export interface PostImage {
  uri: string;
  name: string;
  type: string;
  file?: Blob;
}

/**
 * The multipart form of a post with a photo. On the web the picker gives a File; on a phone
 * React Native uploads a `{ uri, name, type }` part by reading the file at `uri`.
 */
function imageForm(text: string, image: PostImage, clientId?: string): FormData {
  const form = new FormData();
  form.append('text', text);
  if (clientId) form.append('client_id', clientId);
  // Expo's fetch accepts Blob parts, so wrap the native URI with Expo File instead of the
  // legacy React Native { uri, name, type } object. On web the picker already gives a File.
  const part = image.file ?? new File(image.uri);
  form.append('image', part);
  return form;
}

/**
 * Creates a post; with a photo it goes as a multipart form, without one as JSON. The client_id
 * makes a create sent twice (a retry) create it only once (TG-66).
 */
export async function createPost(
  eventId: string,
  text: string,
  image?: PostImage,
  clientId?: string,
): Promise<Post> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/events/{event_id}/posts', {
      params: { path: { event_id: eventId } },
      // openapi-fetch sends a FormData as it is and lets fetch set the multipart boundary.
      body: image
        ? (imageForm(text, image, clientId) as unknown as { text: string })
        : { text, client_id: clientId },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Only if the post did not change after `clientUpdatedAt` (last-write-wins, TG-66). */
export async function updatePost(
  postId: string,
  text: string,
  clientUpdatedAt?: string,
): Promise<Post> {
  return withSession(async (headers) => {
    const { data, response } = await api.PATCH('/api/posts/{post_id}', {
      params: { path: { post_id: postId } },
      body: { text, client_updated_at: clientUpdatedAt },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Only if the post did not change after `clientUpdatedAt` (last-write-wins, TG-66). */
export async function deletePost(postId: string, clientUpdatedAt?: string): Promise<void> {
  await withSession((headers) =>
    api.DELETE('/api/posts/{post_id}', {
      params: { path: { post_id: postId }, query: { client_updated_at: clientUpdatedAt } },
      headers,
    }),
  );
}

export type BestPhoto = components['schemas']['BestPhotoResponse'];

/** Votes the photo of `postId` as the best of the event; a vote the session had moves (TG-67). */
export async function votePhoto(eventId: string, postId: string): Promise<void> {
  await withSession((headers) =>
    api.PUT('/api/events/{event_id}/photo-vote', {
      params: { path: { event_id: eventId } },
      body: { post_id: postId },
      headers,
    }),
  );
}

/** Removes the vote of the session in the event, if it had one (TG-67). */
export async function withdrawPhotoVote(eventId: string): Promise<void> {
  await withSession((headers) =>
    api.DELETE('/api/events/{event_id}/photo-vote', {
      params: { path: { event_id: eventId } },
      headers,
    }),
  );
}

/** The most voted photo of the event, or `post: null` if none has votes (TG-67). */
export async function getBestPhoto(eventId: string): Promise<BestPhoto> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/events/{event_id}/best-photo', {
      params: { path: { event_id: eventId } },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
