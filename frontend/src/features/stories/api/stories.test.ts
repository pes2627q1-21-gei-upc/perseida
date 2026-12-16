import { makeStory, STORY_EVENT_ID } from '../../../../__mocks__/stories';
import { saveTokens } from '../../auth/tokenStorage';
import { createStory, deleteStory, listEventStories } from './stories';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const PHOTO = { uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg' };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

describe('listEventStories (TG-68 criterion 4)', () => {
  it('asks for the stories of the event with the session token', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(json({ stories: [makeStory(1), makeStory(2)] }));

    const stories = await listEventStories(STORY_EVENT_ID);

    expect(stories).toEqual([makeStory(1), makeStory(2)]);
    const request = sentRequest(fetchSpy);
    expect(request.method).toBe('GET');
    expect(new URL(request.url).pathname).toBe(`/api/events/${STORY_EVENT_ID}/stories`);
    expect(request.headers.get('authorization')).toBe('Bearer access-1');
  });
});

describe('createStory (TG-68 criterion 1)', () => {
  it('sends the photo picked on the web as the only part of a multipart form', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(json(makeStory(1, { status: 'pending' }), 201));
    const file = new Blob(['jpeg'], { type: 'image/jpeg' });

    const story = await createStory(STORY_EVENT_ID, { ...PHOTO, file });

    expect(story).toEqual(makeStory(1, { status: 'pending' }));
    const request = sentRequest(fetchSpy);
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe(`/api/events/${STORY_EVENT_ID}/stories`);
    expect(request.headers.get('authorization')).toBe('Bearer access-1');
    expect(request.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
    // React Native types FormData without these methods; the request is the web (undici) one.
    const form = (await request.formData()) as unknown as {
      get(name: string): unknown;
      keys(): Iterable<string>;
    };
    expect(form.get('image')).toBeInstanceOf(Blob);
    // The API refuses any other part.
    expect([...form.keys()]).toEqual(['image']);
  });

  it('on a phone sends the photo as the file part React Native uploads by its uri', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(json(makeStory(1), 201));
    const append = jest.spyOn(FormData.prototype, 'append');

    await createStory(STORY_EVENT_ID, PHOTO);

    expect(append.mock.calls).toEqual([['image', PHOTO]]);
  });
});

describe('deleteStory (TG-68 criterion 5)', () => {
  it('deletes the story by its id with the session token', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    await deleteStory(makeStory(1).id);

    const request = sentRequest(fetchSpy);
    expect(request.method).toBe('DELETE');
    expect(new URL(request.url).pathname).toBe(`/api/stories/${makeStory(1).id}`);
    expect(request.headers.get('authorization')).toBe('Bearer access-1');
  });
});

describe('stories API without a usable answer', () => {
  it.each([
    ['list', () => listEventStories(STORY_EVENT_ID)],
    ['create', () => createStory(STORY_EVENT_ID, PHOTO)],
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
