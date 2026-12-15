import { apodImage, jsonResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { getApodToday } from './getApodToday';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

/** The Authorization header of every request sent; only GET /api/apod answers. */
function mockFetch(respond: () => Response, urls: URL[] = []) {
  const auth: (string | null)[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    auth.push(request.headers.get('authorization'));
    urls.push(new URL(request.url));
    const { pathname } = new URL(request.url);
    return pathname === '/api/apod' ? respond() : new Response(null, { status: 404 });
  });
  return auth;
}

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('getApodToday', () => {
  it('returns the APOD of the contract', async () => {
    mockFetch(() => jsonResponse(apodImage));

    await expect(getApodToday('ca')).resolves.toEqual(apodImage);
  });

  it('rejects with a non-retryable AppError when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));

    const failure = await getApodToday('ca').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });

  it('sends the session, so the server counts the day of the streak (TG-862)', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    const auth = mockFetch(() => jsonResponse(apodImage));

    await getApodToday('ca');

    expect(auth).toEqual(['Bearer access-1']);
  });

  it('still reads the APOD without a session, as a public page', async () => {
    const auth = mockFetch(() => jsonResponse(apodImage));

    await expect(getApodToday('ca')).resolves.toEqual(apodImage);
    expect(auth).toEqual([null]);
  });

  it.each(['ca', 'es', 'en'] as const)(
    'TG-869 asks for the title and the explanation in %s',
    async (lang) => {
      const urls: URL[] = [];
      mockFetch(() => jsonResponse(apodImage), urls);

      await getApodToday(lang);

      expect(urls.map((url) => url.searchParams.get('lang'))).toEqual([lang]);
    },
  );
});
