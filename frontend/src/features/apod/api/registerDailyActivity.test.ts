import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { _resetActiveRefreshPromise } from '../../auth/api/refreshToken';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { registerDailyActivity } from './registerDailyActivity';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

interface Call {
  method: string;
  path: string;
  auth: string | null;
}

/** Records every request and answers with `respond`. */
function mockFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const call = {
      method: request.method,
      path: new URL(request.url).pathname,
      auth: request.headers.get('authorization'),
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

const STREAK = { current_count: 1 };

beforeEach(() => {
  _resetActiveRefreshPromise();
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('registerDailyActivity (TG-862)', () => {
  it('registers the activity of the day with the session', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    const calls = mockFetch(() => jsonResponse(STREAK));

    await expect(registerDailyActivity()).resolves.toBe(true);

    expect(calls).toEqual([
      { method: 'POST', path: '/api/streaks/me/activity', auth: 'Bearer access-1' },
    ]);
  });

  it('renews an expired session and counts the day all the same', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    const calls = mockFetch(({ path, auth }) => {
      if (path === '/api/auth/refresh') {
        return jsonResponse({
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          token_type: 'bearer',
          expires_in: 900,
        });
      }
      return auth === 'Bearer access-2'
        ? jsonResponse(STREAK)
        : problemResponse(401, 'INVALID_SESSION');
    });

    await expect(registerDailyActivity()).resolves.toBe(true);

    expect(calls.map(({ path, auth }) => [path, auth])).toEqual([
      ['/api/streaks/me/activity', 'Bearer access-1'],
      ['/api/auth/refresh', null],
      ['/api/streaks/me/activity', 'Bearer access-2'],
    ]);
  });

  it('does nothing without a session: there is nobody to count the day for', async () => {
    const calls = mockFetch(() => jsonResponse(STREAK));

    await expect(registerDailyActivity()).resolves.toBe(false);

    expect(calls).toEqual([]);
  });
});
