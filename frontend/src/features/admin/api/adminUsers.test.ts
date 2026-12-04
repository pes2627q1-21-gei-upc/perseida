import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeAdminUser, makeAdminUserPage } from '../../../../__mocks__/adminUsers';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./adminUsers') => require('./adminUsers');

const USER_ID = makeAdminUser(1).id;

interface Call {
  method: string;
  url: URL;
  auth: string | null;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      url: new URL(request.url),
      auth: request.headers.get('authorization'),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('listAdminUsers (TG-78, TG-690)', () => {
  it('asks GET /api/admin/users with the session and no empty query params', async () => {
    const page = makeAdminUserPage([makeAdminUser(1)], 'cur-1');
    const calls = mockFetch(() => jsonResponse(page));
    const { listAdminUsers } = load();

    await expect(listAdminUsers({})).resolves.toEqual(page);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe('/api/admin/users');
    expect(calls[0]?.url.search).toBe('');
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('sends q, status and role when they are set', async () => {
    const calls = mockFetch(() => jsonResponse(makeAdminUserPage([])));
    const { listAdminUsers } = load();

    await listAdminUsers({ q: 'ana', status: 'suspended', role: 'moderator' });

    const params = calls[0]?.url.searchParams;
    expect(params?.get('q')).toBe('ana');
    expect(params?.get('status')).toBe('suspended');
    expect(params?.get('role')).toBe('moderator');
    expect(params?.has('cursor')).toBe(false);
  });

  it('does not send keys that are undefined or an empty q', async () => {
    const calls = mockFetch(() => jsonResponse(makeAdminUserPage([])));
    const { listAdminUsers } = load();

    await listAdminUsers({ q: '', status: undefined, role: undefined });

    expect(calls[0]?.url.search).toBe('');
  });

  it('sends the cursor of the previous page', async () => {
    const calls = mockFetch(() => jsonResponse(makeAdminUserPage([])));
    const { listAdminUsers } = load();

    await listAdminUsers({ status: 'active' }, 'cur-1');

    expect(calls[0]?.url.searchParams.get('cursor')).toBe('cur-1');
    expect(calls[0]?.url.searchParams.get('status')).toBe('active');
  });

  it('rejects with a non-retryable INVALID_RESPONSE when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));
    const { listAdminUsers } = load();

    const failure = await listAdminUsers({}).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });

  it.each([
    [401, 'INVALID_SESSION'],
    [403, 'INSUFFICIENT_ROLE'],
    [422, 'INVALID_USER_CURSOR'],
  ])('turns a %i problem+json into the AppError of its code (%s)', async (status, code) => {
    mockFetch(() => problemResponse(status, code));
    const { listAdminUsers } = load();

    const failure = await listAdminUsers({}, 'bad').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code, status });
  });

  it('renews the session once on a 401 and repeats the request with the new token', async () => {
    const page = makeAdminUserPage([makeAdminUser(1)]);
    const calls = mockFetch((call) => {
      if (call.url.pathname === '/api/auth/refresh') {
        return jsonResponse({
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          token_type: 'bearer',
          expires_in: 900,
        });
      }
      return call.auth === 'Bearer access-1'
        ? problemResponse(401, 'INVALID_SESSION')
        : jsonResponse(page);
    });
    const { listAdminUsers } = load();

    await expect(listAdminUsers({})).resolves.toEqual(page);

    const admin = calls.filter((call) => call.url.pathname === '/api/admin/users');
    expect(admin).toHaveLength(2);
    expect(admin[1]?.auth).toBe('Bearer access-2');
  });
});

describe('suspendUser (TG-78, TG-690)', () => {
  it('asks PUT /api/admin/users/{user_id}/suspension with the reason as is', async () => {
    const suspended = makeAdminUser(1, {
      status: 'suspended',
      suspension: {
        reason: '  spam  ',
        at: '2026-12-01T10:00:00Z',
        by: USER_ID,
        by_display_name: 'Ada',
      },
    });
    const calls = mockFetch(() => jsonResponse(suspended));
    const { suspendUser } = load();

    await expect(suspendUser(USER_ID, '  spam  ')).resolves.toEqual(suspended);

    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url.pathname).toBe(`/api/admin/users/${USER_ID}/suspension`);
    expect(calls[0]?.body).toEqual({ reason: '  spam  ' });
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('rejects with INVALID_RESPONSE when the 200 has no body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));
    const { suspendUser } = load();

    const failure = await suspendUser(USER_ID, 'x').catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it.each([
    [403, 'CANNOT_SUSPEND_ADMIN'],
    [404, 'USER_NOT_FOUND'],
    [409, 'ACCOUNT_ALREADY_SUSPENDED'],
  ])('turns a %i problem+json into the AppError of its code (%s)', async (status, code) => {
    mockFetch(() => problemResponse(status, code));
    const { suspendUser } = load();

    const failure = await suspendUser(USER_ID, 'x').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code, status, retryable: false });
  });

  it('keeps the per-field errors of a 422 (empty or too long reason)', async () => {
    mockFetch(() =>
      problemResponse(422, 'SUSPENSION_REASON_EMPTY', {
        errors: [{ field: 'reason', message: 'Reason is empty', type: 'value_error' }],
      }),
    );
    const { suspendUser } = load();

    const failure = await suspendUser(USER_ID, '   ').catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'SUSPENSION_REASON_EMPTY', status: 422 });
    expect((failure as AppError).fieldErrors).toEqual([
      { field: 'reason', message: 'Reason is empty', type: 'value_error' },
    ]);
  });
});

describe('reactivateUser (TG-78, TG-690)', () => {
  it('asks DELETE /api/admin/users/{user_id}/suspension with the session and returns the user', async () => {
    const active = makeAdminUser(1);
    const calls = mockFetch(() => jsonResponse(active));
    const { reactivateUser } = load();

    await expect(reactivateUser(USER_ID)).resolves.toEqual(active);

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe(`/api/admin/users/${USER_ID}/suspension`);
    expect(calls[0]?.body).toBeUndefined();
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('rejects with INVALID_RESPONSE when the 200 has no body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));
    const { reactivateUser } = load();

    const failure = await reactivateUser(USER_ID).catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [409, 'ACCOUNT_NOT_SUSPENDABLE'],
  ])('turns a %i problem+json into the AppError of its code (%s)', async (status, code) => {
    mockFetch(() => problemResponse(status, code));
    const { reactivateUser } = load();

    const failure = await reactivateUser(USER_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code, status });
  });
});
