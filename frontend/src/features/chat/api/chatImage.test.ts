import { saveTokens } from '../../auth/tokenStorage';
import { uploadChatImage } from './chatImage';

jest.mock('expo-file-system', () => ({
  File: class MockExpoFile extends Blob {
    uri: string;

    constructor(uri: string) {
      super(['jpeg'], { type: 'image/jpeg' });
      this.uri = uri;
    }
  },
}));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const IMAGE = { uri: 'file:///lluna.jpg', name: 'lluna.jpg', type: 'image/jpeg' };

function created() {
  return new Response(
    JSON.stringify({ image: 'chat/0193.jpg', image_url: '/media/chat/0193.jpg' }),
    { status: 201, headers: { 'Content-Type': 'application/json' } },
  );
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});
afterEach(() => jest.restoreAllMocks());

describe('uploadChatImage (TG-949)', () => {
  it('posts the photo as a multipart form to /api/chat/images and returns its reference', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());

    const uploaded = await uploadChatImage(IMAGE);

    const request = fetchSpy.mock.calls[0]![0] as Request;
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/chat/images');
    const form = (await request.formData()) as unknown as { get(name: string): unknown };
    expect(form.get('image')).toBeInstanceOf(Blob);
    expect(uploaded).toEqual({ image: 'chat/0193.jpg', image_url: '/media/chat/0193.jpg' });
  });

  it('uploads the File of the web picker as it is', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(created());
    const file = new Blob(['png'], { type: 'image/png' });

    await uploadChatImage({ ...IMAGE, file });

    const request = fetchSpy.mock.calls[0]![0] as Request;
    const form = (await request.formData()) as unknown as { get(name: string): Blob };
    expect(form.get('image').type).toBe('image/png');
  });

  it.each([
    [413, 'IMAGE_TOO_LARGE', false],
    [422, 'INVALID_IMAGE', false],
    [429, 'RATE_LIMITED', true],
    [503, 'MEDIA_UNAVAILABLE', true],
  ])('turns a %s problem into an AppError with its code', async (status, code, retryable) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ type: 'about:blank', title: code, status, code }), {
        status,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    await expect(uploadChatImage(IMAGE)).rejects.toMatchObject({ code, status, retryable });
  });

  it('fails with a final INVALID_RESPONSE when a 2xx has no body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201, headers: { 'Content-Length': '0' } }));

    await expect(uploadChatImage(IMAGE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  });
});
