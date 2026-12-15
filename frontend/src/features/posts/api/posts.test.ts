import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { saveTokens } from '../../auth/tokenStorage';
import { createPost, listEventPosts, updatePost } from './posts';
import { File as ExpoFile } from 'expo-file-system';

jest.mock('expo-file-system', () => ({
  File: class MockExpoFile extends Blob {
    uri: string;

    constructor(uri: string) {
      super(['jpeg'], { type: 'image/jpeg' });
      this.uri = uri;
    }
  },
}));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

/** A 2xx with no body: openapi-fetch gives no data for it. */
function emptyOk() {
  return new Response(null, { status: 200, headers: { 'Content-Length': '0' } });
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('posts API', () => {
  it.each([
    ['list', () => listEventPosts(EVENT_ID)],
    ['create', () => createPost(EVENT_ID, 'Hola')],
    ['update', () => updatePost('01a1bd9a-0000-7000-8000-000000000001', 'Hola')],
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

describe('createPost with an image (TG-96)', () => {
  function created() {
    return new Response(JSON.stringify(makePost(1, { image_url: '/media/posts/a.jpg' })), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  function sentRequest(fetchSpy: jest.SpyInstance): Request {
    return fetchSpy.mock.calls[0][0] as Request;
  }

  it('TG-96 sends the text and the photo picked on the web as a multipart form', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());
    const file = new Blob(['jpeg'], { type: 'image/jpeg' });

    const post = await createPost(EVENT_ID, 'Saturn', {
      uri: 'blob:photo',
      name: 'saturn.jpg',
      type: 'image/jpeg',
      file,
    });

    const request = sentRequest(fetchSpy);
    expect(request.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
    // React Native types FormData without `get`; the request is the web (undici) one.
    const form = (await request.formData()) as unknown as { get(name: string): unknown };
    expect(form.get('text')).toBe('Saturn');
    expect(form.get('image')).toBeInstanceOf(Blob);
    expect(post.image_url).toBe('/media/posts/a.jpg');
  });

  it('TG-66 (review PR #248) sends the client_id in the multipart form, so a retry creates it once', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());

    await createPost(
      EVENT_ID,
      'Saturn',
      { uri: 'blob:photo', name: 'saturn.jpg', type: 'image/jpeg', file: new Blob(['jpeg']) },
      'client-1',
    );

    const form = (await sentRequest(fetchSpy).formData()) as unknown as {
      get(name: string): unknown;
    };
    expect(form.get('client_id')).toBe('client-1');
  });

  it('TG-924 sends a phone photo as an Expo File Blob so Expo fetch accepts the multipart part', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());
    const append = jest.spyOn(FormData.prototype, 'append');

    await createPost(EVENT_ID, 'Saturn', {
      uri: 'file:///photo.jpg',
      name: 'photo.jpg',
      type: 'image/jpeg',
    });

    expect(append).toHaveBeenCalledWith('text', 'Saturn');
    const imagePart = append.mock.calls.find(([name]) => name === 'image')?.[1];
    expect(imagePart).toBeInstanceOf(ExpoFile);
    expect((imagePart as ExpoFile).uri).toBe('file:///photo.jpg');
  });

  it('TG-96 without a photo still sends the text as JSON', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());

    await createPost(EVENT_ID, 'Saturn');

    const request = sentRequest(fetchSpy);
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(await request.json()).toEqual({ text: 'Saturn' });
  });
});
