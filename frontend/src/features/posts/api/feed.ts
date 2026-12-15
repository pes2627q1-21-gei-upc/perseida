import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import type { Post, PostImage, PostPage } from './posts';

export type PostComment = components['schemas']['PostCommentResponse'];
export type CommentPage = components['schemas']['CommentPageResponse'];
export type PostLikeResult = components['schemas']['PostLikeResponse'];

export interface CreateFeedPostOptions {
  eventId?: string;
  image?: PostImage;
  clientId?: string;
}

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

function feedImageForm(
  text: string,
  options: CreateFeedPostOptions & { image: PostImage },
): FormData {
  const form = new FormData();
  form.append('text', text);
  if (options.eventId) form.append('event_id', options.eventId);
  if (options.clientId) form.append('client_id', options.clientId);
  const part = options.image.file ?? {
    uri: options.image.uri,
    name: options.image.name,
    type: options.image.type,
  };
  form.append('image', part as Blob);
  return form;
}

/** One page of the general feed, newest first. `cursor` is the `next_cursor` of the previous page. */
export async function listFeedPosts(cursor?: string): Promise<PostPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/posts', {
      params: { query: cursor ? { cursor } : {} },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/**
 * Creates a post in the general feed, optionally linked to an event and/or with a photo.
 * Without a photo it is sent as JSON; with a photo it is sent as multipart FormData.
 */
export async function createFeedPost(text: string, options?: CreateFeedPostOptions): Promise<Post> {
  return withSession(async (headers) => {
    const body = options?.image
      ? (feedImageForm(text, { ...options, image: options.image }) as unknown as { text: string })
      : {
          text,
          ...(options?.eventId ? { event_id: options.eventId } : {}),
          ...(options?.clientId ? { client_id: options.clientId } : {}),
        };
    const { data, response } = await api.POST('/api/posts', {
      body,
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Likes an approved post (idempotent). */
export async function likePost(postId: string): Promise<PostLikeResult> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/posts/{post_id}/like', {
      params: { path: { post_id: postId } },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Removes the session user's like from an approved post (idempotent). */
export async function unlikePost(postId: string): Promise<PostLikeResult> {
  return withSession(async (headers) => {
    const { data, response } = await api.DELETE('/api/posts/{post_id}/like', {
      params: { path: { post_id: postId } },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** One page of comments on an approved post, newest first. */
export async function listPostComments(postId: string, cursor?: string): Promise<CommentPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/posts/{post_id}/comments', {
      params: { path: { post_id: postId }, query: cursor ? { cursor } : {} },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Creates a plain-text comment on an approved post. */
export async function createPostComment(postId: string, text: string): Promise<PostComment> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/posts/{post_id}/comments', {
      params: { path: { post_id: postId } },
      body: { text },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Deletes a comment authored by the current user. */
export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  await withSession((headers) =>
    api.DELETE('/api/posts/{post_id}/comments/{comment_id}', {
      params: { path: { post_id: postId, comment_id: commentId } },
      headers,
    }),
  );
}
