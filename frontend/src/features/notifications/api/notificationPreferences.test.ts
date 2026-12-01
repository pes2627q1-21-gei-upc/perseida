import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { _resetActiveRefreshPromise } from '../../auth/api/refreshToken';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { getNotificationPreferences, saveNotificationPreferences } from './notificationPreferences';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const saved = {
  categories: ['lunar', 'launch'] as ('lunar' | 'launch')[],
  lead_times: ['1d', '7d'] as ('1d' | '7d')[],
  location: { latitude: 41.3874, longitude: 2.1686, radius_km: 50 },
};

beforeEach(async () => {
  _resetActiveRefreshPromise();
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  _resetActiveRefreshPromise();
  jest.restoreAllMocks();
});

function mockFetch(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

function sent(spy: jest.SpyInstance) {
  const request = spy.mock.calls[0][0] as Request;
  return { url: new URL(request.url), method: request.method, request };
}

describe('getNotificationPreferences (TG-74)', () => {
  it('asks GET /api/users/me/notification-preferences and returns the body of the contract', async () => {
    const spy = mockFetch(() => jsonResponse(saved));

    await expect(getNotificationPreferences()).resolves.toEqual(saved);
    const { url, method } = sent(spy);
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/api/users/me/notification-preferences');
  });

  it('rejects with a non-retryable INVALID_RESPONSE AppError when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));

    const failure = await getNotificationPreferences().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });
});

describe('saveNotificationPreferences (TG-74)', () => {
  it('sends a PUT with the preferences as JSON body and returns what the API answers', async () => {
    const spy = mockFetch(() => jsonResponse(saved));

    await expect(saveNotificationPreferences(saved)).resolves.toEqual(saved);
    const { url, method, request } = sent(spy);
    expect(method).toBe('PUT');
    expect(url.pathname).toBe('/api/users/me/notification-preferences');
    await expect(request.clone().json()).resolves.toEqual(saved);
  });

  it('sends location null as is (anywhere)', async () => {
    const spy = mockFetch(() => jsonResponse({ ...saved, location: null }));
    const body = { ...saved, location: null };

    await saveNotificationPreferences(body);

    await expect(sent(spy).request.clone().json()).resolves.toEqual(body);
  });

  it('rejects with a non-retryable INVALID_RESPONSE AppError when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));

    const failure = await saveNotificationPreferences(saved).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });

  it('rejects with the AppError of a 422 and its errors per field', async () => {
    mockFetch(() =>
      problemResponse(422, 'VALIDATION_ERROR', {
        errors: [{ field: 'lead_times', message: 'Field required', type: 'missing' }],
      }),
    );

    const failure = await saveNotificationPreferences(saved).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
      retryable: false,
      fieldErrors: [{ field: 'lead_times', message: 'Field required', type: 'missing' }],
    });
  });

  it('rejects with the AppError of a server error, retryable', async () => {
    mockFetch(() => problemResponse(500, 'INTERNAL_ERROR'));

    await expect(saveNotificationPreferences(saved)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      retryable: true,
    });
  });
});

describe('the session (preferences are private)', () => {
  const calls = [
    ['get', () => getNotificationPreferences()],
    ['save', () => saveNotificationPreferences(saved)],
  ] as const;

  it.each(calls)('%s sends the access token of the session as Bearer', async (_, call) => {
    const spy = mockFetch(() => jsonResponse(saved));

    await call();

    expect(sent(spy).request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it.each(calls)(
    '%s fails with INVALID_SESSION without calling the API when there is no session',
    async (_, call) => {
      const spy = mockFetch(() => jsonResponse(saved));
      await clearTokens();

      await expect(call()).rejects.toMatchObject({ code: 'INVALID_SESSION', status: 401 });
      expect(spy).not.toHaveBeenCalled();
    },
  );

  it.each(calls)(
    '%s renews the session once after a 401 and repeats with the new token',
    async (_, call) => {
      const seen: { path: string; auth: string | null }[] = [];
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const request = input as Request;
        const { pathname } = new URL(request.url);
        const auth = request.headers.get('authorization');
        seen.push({ path: pathname, auth });
        if (pathname === '/api/auth/refresh') {
          return jsonResponse({
            access_token: 'access-2',
            refresh_token: 'refresh-2',
            token_type: 'bearer',
            expires_in: 900,
          });
        }
        return auth === 'Bearer access-2'
          ? jsonResponse(saved)
          : problemResponse(401, 'INVALID_SESSION');
      });

      await call();

      const path = '/api/users/me/notification-preferences';
      expect(seen.map((item) => item.path)).toEqual([path, '/api/auth/refresh', path]);
      expect(seen[2]?.auth).toBe('Bearer access-2');
    },
  );

  it('a 403 becomes an AppError with its code, without renewing the session', async () => {
    const spy = mockFetch(() => problemResponse(403, 'FORBIDDEN'));

    await expect(getNotificationPreferences()).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
