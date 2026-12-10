// TG-62 (PR 3): the calls of the follows. A session is needed; failures become AppError.
import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { _resetActiveRefreshPromise } from '../../auth/api/refreshToken';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { followUser, getFollowingIds, listFollowers, listFollowing, unfollowUser } from './follows';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const USER_ID = '01a19288-a3f6-7576-a37b-8926ca81b9aa';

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

describe('followUser (TG-62)', () => {
  it('sends a POST to /api/users/{id}/follow with the session and resolves on a 204', async () => {
    const spy = mockFetch(() => new Response(null, { status: 204 }));

    await expect(followUser(USER_ID)).resolves.toBeUndefined();

    const { url, method, request } = sent(spy);
    expect(method).toBe('POST');
    expect(url.pathname).toBe(`/api/users/${USER_ID}/follow`);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [422, 'CANNOT_FOLLOW_SELF'],
    [403, 'FOLLOW_BLOCKED'],
  ])('rejects with the AppError of a %i (%s)', async (status, code) => {
    mockFetch(() => problemResponse(status, code));

    const failure = await followUser(USER_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code, status, retryable: false });
  });

  it('fails with INVALID_SESSION without calling the API when there is no session', async () => {
    await clearTokens();
    const spy = mockFetch(() => new Response(null, { status: 204 }));

    await expect(followUser(USER_ID)).rejects.toMatchObject({ code: 'INVALID_SESSION' });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('unfollowUser (TG-62)', () => {
  it('sends a DELETE to /api/users/{id}/follow with the session and resolves on a 204', async () => {
    const spy = mockFetch(() => new Response(null, { status: 204 }));

    await expect(unfollowUser(USER_ID)).resolves.toBeUndefined();

    const { url, method, request } = sent(spy);
    expect(method).toBe('DELETE');
    expect(url.pathname).toBe(`/api/users/${USER_ID}/follow`);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('rejects with the AppError of the server', async () => {
    mockFetch(() => problemResponse(503, 'SESSION_UNAVAILABLE'));

    await expect(unfollowUser(USER_ID)).rejects.toMatchObject({
      code: 'SESSION_UNAVAILABLE',
      retryable: true,
    });
  });
});

describe('getFollowingIds (TG-62)', () => {
  it('asks GET /api/users/me/following/ids and returns the ids as a list', async () => {
    const spy = mockFetch(() => jsonResponse({ ids: ['u2', 'u3'] }));

    await expect(getFollowingIds()).resolves.toEqual(['u2', 'u3']);

    const { url, method, request } = sent(spy);
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/api/users/me/following/ids');
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('returns an empty list when nobody is followed', async () => {
    mockFetch(() => jsonResponse({ ids: [] }));

    await expect(getFollowingIds()).resolves.toEqual([]);
  });

  it('rejects with a non-retryable AppError when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));

    const failure = await getFollowingIds().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });
});

// TG-62 (PR 5): the lists of followers and followed, one page per cursor.
const PAGE = {
  items: [
    {
      id: 'u2',
      display_name: 'Marta Vidal',
      avatar_url: null,
      followed_at: '2026-12-01T10:00:00Z',
      is_following: true,
    },
  ],
  next_cursor: 'cursor-2',
};

describe.each([
  ['listFollowers', listFollowers, 'followers'],
  ['listFollowing', listFollowing, 'following'],
] as const)('%s (TG-62)', (_name, list, segment) => {
  it(`sends a GET to /api/users/{id}/${segment} with the session and returns the page`, async () => {
    const spy = mockFetch(() => jsonResponse(PAGE));

    await expect(list(USER_ID)).resolves.toEqual(PAGE);

    const { url, method, request } = sent(spy);
    expect(method).toBe('GET');
    expect(url.pathname).toBe(`/api/users/${USER_ID}/${segment}`);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('asks for the first page without cursor and without limit when none is given', async () => {
    const spy = mockFetch(() => jsonResponse(PAGE));

    await list(USER_ID);

    const { url } = sent(spy);
    expect(url.searchParams.has('cursor')).toBe(false);
    expect(url.searchParams.has('limit')).toBe(false);
  });

  it('sends the cursor and the limit as query parameters', async () => {
    const spy = mockFetch(() => jsonResponse(PAGE));

    await list(USER_ID, { cursor: 'cursor-2', limit: 20 });

    const { url } = sent(spy);
    expect(url.searchParams.get('cursor')).toBe('cursor-2');
    expect(url.searchParams.get('limit')).toBe('20');
  });

  it('returns the last page with a null cursor', async () => {
    mockFetch(() => jsonResponse({ items: [], next_cursor: null }));

    await expect(list(USER_ID)).resolves.toEqual({ items: [], next_cursor: null });
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [422, 'INVALID_FOLLOW_CURSOR'],
    [503, 'SESSION_UNAVAILABLE'],
  ])('rejects with the AppError of a %i (%s)', async (status, code) => {
    mockFetch(() => problemResponse(status, code));

    const failure = await list(USER_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code, status });
  });

  it('rejects with INVALID_RESPONSE on a 2xx without a body', async () => {
    mockFetch(() => new Response(null, { status: 204 }));

    await expect(list(USER_ID)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  });

  it('fails with INVALID_SESSION without calling the API when there is no session', async () => {
    await clearTokens();
    const spy = mockFetch(() => jsonResponse(PAGE));

    await expect(list(USER_ID)).rejects.toMatchObject({ code: 'INVALID_SESSION' });
    expect(spy).not.toHaveBeenCalled();
  });
});
