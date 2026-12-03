import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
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
function imageForm(text: string, image: PostImage): FormData {
  const form = new FormData();
  form.append('text', text);
  const part = image.file ?? { uri: image.uri, name: image.name, type: image.type };
  form.append('image', part as Blob);
  return form;
}

/** Creates a post; with a photo it goes as a multipart form, without one as JSON. */
export async function createPost(eventId: string, text: string, image?: PostImage): Promise<Post> {
  const { data, response } = await api.POST('/api/events/{event_id}/posts', {
    params: { path: { event_id: eventId } },
    // openapi-fetch sends a FormData as it is and lets fetch set the multipart boundary.
    body: image ? (imageForm(text, image) as unknown as { text: string }) : { text },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

export async function updatePost(postId: string, text: string): Promise<Post> {
  const { data, response } = await api.PATCH('/api/posts/{post_id}', {
    params: { path: { post_id: postId } },
    body: { text },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

export async function deletePost(postId: string): Promise<void> {
  await api.DELETE('/api/posts/{post_id}', {
    params: { path: { post_id: postId } },
    headers: await authHeaders(),
  });
}
