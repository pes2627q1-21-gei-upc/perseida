import { jsonResponse } from '../../../../__mocks__/apod';
import { commentPage, EVENT_ID, makeComment, makePost } from '../../../../__mocks__/posts';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import {
  createFeedPost,
  createPostComment,
  deletePostComment,
  likePost,
  listFeedPosts,
  listPostComments,
  unlikePost,
} from './feed';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const POST_ID = makePost(1).id;
const COMMENT_ID = makeComment(1).id;

/** A 2xx with no body: openapi-fetch gives no data for it. */
function emptyOk() {
  return new Response(null, { status: 200, headers: { 'Content-Length': '0' } });
}

function sentRequest(fetchSpy: jest.SpyInstance): Request {
  return fetchSpy.mock.calls[0][0] as Request;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('feed API (TG-860)', () => {
  describe('listFeedPosts', () => {
    it('fetches the first page without cursor and with the session token', async () => {
      const page = { items: [makePost(1)], next_cursor: 'c1' };
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(page));

      const result = await listFeedPosts();

      const request = sentRequest(fetchSpy);
      const url = new URL(request.url);
      expect(request.method).toBe('GET');
      expect(url.pathname).toBe('/api/posts');
      expect(url.searchParams.has('cursor')).toBe(false);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(result).toEqual(page);
    });

    it('sends the cursor query param when requesting a subsequent page', async () => {
      const page = { items: [makePost(2)], next_cursor: null };
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(page));

      const result = await listFeedPosts('c1');

      const url = new URL(sentRequest(fetchSpy).url);
      expect(url.pathname).toBe('/api/posts');
      expect(url.searchParams.get('cursor')).toBe('c1');
      expect(result).toEqual(page);
    });
  });

  describe('createFeedPost', () => {
    function created(overrides: Record<string, unknown> = {}) {
      return jsonResponse(makePost(1, overrides), 201);
    }

    it('sends JSON without image when no options are provided', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());

      const post = await createFeedPost('Nit clara');

      const request = sentRequest(fetchSpy);
      expect(request.method).toBe('POST');
      expect(new URL(request.url).pathname).toBe('/api/posts');
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(request.headers.get('content-type')).toBe('application/json');
      expect(await request.json()).toEqual({ text: 'Nit clara' });
      expect(post.id).toBe(POST_ID);
    });

    it('sends event_id and client_id in JSON when provided without an image', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());

      await createFeedPost('Eclipsi parcial', { eventId: EVENT_ID, clientId: 'client-1' });

      const request = sentRequest(fetchSpy);
      expect(request.headers.get('content-type')).toBe('application/json');
      expect(await request.json()).toEqual({
        text: 'Eclipsi parcial',
        event_id: EVENT_ID,
        client_id: 'client-1',
      });
    });

    it('sends a web photo with event_id and client_id as multipart FormData', async () => {
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(created({ image_url: '/media/posts/saturn.jpg' }));
      const file = new Blob(['jpeg'], { type: 'image/jpeg' });

      const post = await createFeedPost('Saturn', {
        eventId: EVENT_ID,
        clientId: 'client-2',
        image: { uri: 'blob:photo', name: 'saturn.jpg', type: 'image/jpeg', file },
      });

      const request = sentRequest(fetchSpy);
      expect(request.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
      const form = (await request.formData()) as unknown as { get(name: string): unknown };
      expect(form.get('text')).toBe('Saturn');
      expect(form.get('event_id')).toBe(EVENT_ID);
      expect(form.get('client_id')).toBe('client-2');
      expect(form.get('image')).toBeInstanceOf(Blob);
      expect(post.image_url).toBe('/media/posts/saturn.jpg');
    });

    it('appends the React Native file part when uploading from a phone', async () => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());
      const append = jest.spyOn(FormData.prototype, 'append');

      await createFeedPost('Lluna plena', {
        image: { uri: 'file:///moon.jpg', name: 'moon.jpg', type: 'image/jpeg' },
      });

      expect(append).toHaveBeenCalledWith('text', 'Lluna plena');
      expect(append).toHaveBeenCalledWith('image', {
        uri: 'file:///moon.jpg',
        name: 'moon.jpg',
        type: 'image/jpeg',
      });
    });
  });

  describe('likePost and unlikePost', () => {
    it('sends POST /api/posts/{post_id}/like and returns the updated counter', async () => {
      const likeResult = { likes_count: 3, liked_by_me: true };
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(likeResult));

      const result = await likePost(POST_ID);

      const request = sentRequest(fetchSpy);
      expect(request.method).toBe('POST');
      expect(new URL(request.url).pathname).toBe(`/api/posts/${POST_ID}/like`);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(result).toEqual(likeResult);
    });

    it('sends DELETE /api/posts/{post_id}/like and returns the updated counter', async () => {
      const unlikeResult = { likes_count: 2, liked_by_me: false };
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonResponse(unlikeResult));

      const result = await unlikePost(POST_ID);

      const request = sentRequest(fetchSpy);
      expect(request.method).toBe('DELETE');
      expect(new URL(request.url).pathname).toBe(`/api/posts/${POST_ID}/like`);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(result).toEqual(unlikeResult);
    });
  });

  describe('comments endpoints', () => {
    it('lists comments without cursor', async () => {
      const page = commentPage([makeComment(1)], 'c2');
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(page));

      const result = await listPostComments(POST_ID);

      const request = sentRequest(fetchSpy);
      const url = new URL(request.url);
      expect(request.method).toBe('GET');
      expect(url.pathname).toBe(`/api/posts/${POST_ID}/comments`);
      expect(url.searchParams.has('cursor')).toBe(false);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(result).toEqual(page);
    });

    it('lists comments with a cursor', async () => {
      const page = commentPage([makeComment(2)], null);
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(page));

      const result = await listPostComments(POST_ID, 'c2');

      const url = new URL(sentRequest(fetchSpy).url);
      expect(url.pathname).toBe(`/api/posts/${POST_ID}/comments`);
      expect(url.searchParams.get('cursor')).toBe('c2');
      expect(result).toEqual(page);
    });

    it('creates a comment with POST /api/posts/{post_id}/comments', async () => {
      const created = makeComment(1, { text: 'Gran captura!' });
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonResponse(created, 201));

      const result = await createPostComment(POST_ID, 'Gran captura!');

      const request = sentRequest(fetchSpy);
      expect(request.method).toBe('POST');
      expect(new URL(request.url).pathname).toBe(`/api/posts/${POST_ID}/comments`);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
      expect(await request.json()).toEqual({ text: 'Gran captura!' });
      expect(result).toEqual(created);
    });

    it('deletes a comment with DELETE /api/posts/{post_id}/comments/{comment_id}', async () => {
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(null, { status: 204 }));

      await expect(deletePostComment(POST_ID, COMMENT_ID)).resolves.toBeUndefined();

      const request = sentRequest(fetchSpy);
      expect(request.method).toBe('DELETE');
      expect(new URL(request.url).pathname).toBe(`/api/posts/${POST_ID}/comments/${COMMENT_ID}`);
      expect(request.headers.get('authorization')).toBe('Bearer access-1');
    });
  });

  describe('INVALID_RESPONSE on empty 2xx', () => {
    it.each([
      ['listFeedPosts', () => listFeedPosts()],
      ['createFeedPost', () => createFeedPost('Hola')],
      ['likePost', () => likePost(POST_ID)],
      ['unlikePost', () => unlikePost(POST_ID)],
      ['listPostComments', () => listPostComments(POST_ID)],
      ['createPostComment', () => createPostComment(POST_ID, 'Hola')],
    ])('%s fails with a final INVALID_RESPONSE when a 2xx has no body', async (_, call) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(emptyOk());

      await expect(call()).rejects.toMatchObject({
        kind: 'http',
        code: 'INVALID_RESPONSE',
        status: 200,
        retryable: false,
      });
    });
  });

  describe('missing session', () => {
    it.each([
      ['listFeedPosts', () => listFeedPosts()],
      ['createFeedPost', () => createFeedPost('Hola')],
      ['likePost', () => likePost(POST_ID)],
      ['unlikePost', () => unlikePost(POST_ID)],
      ['listPostComments', () => listPostComments(POST_ID)],
      ['createPostComment', () => createPostComment(POST_ID, 'Hola')],
      ['deletePostComment', () => deletePostComment(POST_ID, COMMENT_ID)],
    ])('%s rejects with INVALID_SESSION without calling fetch', async (_, call) => {
      await clearTokens();
      const fetchSpy = jest.spyOn(globalThis, 'fetch');

      await expect(call()).rejects.toMatchObject({
        code: 'INVALID_SESSION',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
