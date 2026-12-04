import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeAdminUser, makeAdminUserPage } from '../../../../__mocks__/adminUsers';
import { deferredResponse } from '../../../../__mocks__/pendingResponses';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import type { AdminUserPage } from '../api/adminUsers';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// Imported inside each test so a missing module fails that test (red), not the whole file.
/* eslint-disable @typescript-eslint/no-require-imports */
const loadMutations = (): typeof import('./useAdminUserMutations') =>
  require('./useAdminUserMutations');
const loadKeys = (): typeof import('./useAdminUsers') => require('./useAdminUsers');
/* eslint-enable @typescript-eslint/no-require-imports */

type Cache = InfiniteData<AdminUserPage, string | undefined>;

const TARGET = makeAdminUser(1);
const OTHER = makeAdminUser(2);
const NOW = new Date('2026-12-02T10:00:00.000Z');

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function cacheOf(...pages: AdminUserPage[]): Cache {
  return { pages, pageParams: pages.map((_, i) => (i === 0 ? undefined : `c${i}`)) };
}

/** Seeds an unfiltered list (two pages, the target on the second) and a filtered one without it. */
async function seed() {
  const { adminUserKeys } = loadKeys();
  const all = cacheOf(makeAdminUserPage([OTHER], 'c1'), makeAdminUserPage([TARGET], null));
  const filtered = cacheOf(makeAdminUserPage([makeAdminUser(3, { role: 'admin' })]));
  client.setQueryData(adminUserKeys.list({}), all);
  client.setQueryData(adminUserKeys.list({ role: 'admin' }), filtered);
  return { adminUserKeys, all, filtered };
}

function rowIn(data: Cache | undefined, id: string) {
  return data?.pages.flatMap((page) => page.items).find((user) => user.id === id);
}

beforeEach(async () => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'nextTick',
      'queueMicrotask',
    ],
  });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  jest.useRealTimers();
  client.clear();
  await clearTokens();
  jest.restoreAllMocks();
});

describe('useSuspendUser (TG-78, TG-690)', () => {
  it('changes the row at once, before the API answers', async () => {
    const { adminUserKeys } = await seed();
    const answer = deferredResponse();
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => answer.response);
    const { useSuspendUser } = loadMutations();

    const { result } = await renderHook(() => useSuspendUser(), { wrapper });
    await act(async () => {
      result.current.mutate({ userId: TARGET.id, reason: 'spam' });
    });

    await waitFor(() =>
      expect(rowIn(client.getQueryData<Cache>(adminUserKeys.list({})), TARGET.id)).toMatchObject({
        status: 'suspended',
        suspension: { reason: 'spam', at: NOW.toISOString(), by: null, by_display_name: null },
      }),
    );
    expect(result.current.isPending).toBe(true);
    // The rest of the rows are untouched.
    expect(rowIn(client.getQueryData<Cache>(adminUserKeys.list({})), OTHER.id)).toEqual(OTHER);

    answer.answer(
      jsonResponse({
        ...TARGET,
        status: 'suspended',
        suspension: { reason: 'spam', at: NOW.toISOString(), by: OTHER.id },
      }),
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('sends PUT with the reason and the session', async () => {
    await seed();
    const requests: Request[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push(request.clone());
      return jsonResponse({ ...TARGET, status: 'suspended' });
    });
    const { useSuspendUser } = loadMutations();

    const { result } = await renderHook(() => useSuspendUser(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ userId: TARGET.id, reason: 'spam' });
    });

    const suspension = requests.find((r) => r.method === 'PUT');
    expect(new URL(suspension?.url ?? '').pathname).toBe(
      `/api/admin/users/${TARGET.id}/suspension`,
    );
    expect(await suspension?.json()).toEqual({ reason: 'spam' });
    expect(suspension?.headers.get('authorization')).toBe('Bearer access-1');
  });

  it('restores the exact snapshot (all pages and filters) and gives an AppError when the API fails', async () => {
    const { adminUserKeys, all, filtered } = await seed();
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(409, 'ACCOUNT_ALREADY_SUSPENDED'));
    const { useSuspendUser } = loadMutations();

    const { result } = await renderHook(() => useSuspendUser(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ userId: TARGET.id, reason: 'spam' })
        .catch(() => undefined);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error).toMatchObject({ code: 'ACCOUNT_ALREADY_SUSPENDED', status: 409 });
    // Invalidation refetches in the background; the snapshot was put back before that.
    expect(client.getQueryData(adminUserKeys.list({}))).toEqual(all);
    expect(client.getQueryData(adminUserKeys.list({ role: 'admin' }))).toEqual(filtered);
  });

  it('invalidates the admin users queries when it ends, on success and on error', async () => {
    const { adminUserKeys } = await seed();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const { useSuspendUser } = loadMutations();
    const { result } = await renderHook(() => useSuspendUser(), { wrapper });

    fetchSpy.mockImplementation(async () => jsonResponse({ ...TARGET, status: 'suspended' }));
    await act(async () => {
      await result.current.mutateAsync({ userId: TARGET.id, reason: 'spam' });
    });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: adminUserKeys.all }),
    );

    invalidate.mockClear();
    fetchSpy.mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));
    await act(async () => {
      await result.current.mutateAsync({ userId: TARGET.id, reason: 'x' }).catch(() => undefined);
    });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: adminUserKeys.all }),
    );
  });

  it('does not break a filtered list that does not contain the row', async () => {
    const { adminUserKeys, filtered } = await seed();
    const answer = deferredResponse();
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => answer.response);
    const { useSuspendUser } = loadMutations();

    const { result } = await renderHook(() => useSuspendUser(), { wrapper });
    await act(async () => {
      result.current.mutate({ userId: TARGET.id, reason: 'spam' });
    });

    await waitFor(() =>
      expect(rowIn(client.getQueryData<Cache>(adminUserKeys.list({})), TARGET.id)?.status).toBe(
        'suspended',
      ),
    );
    expect(client.getQueryData(adminUserKeys.list({ role: 'admin' }))).toEqual(filtered);
    answer.answer(jsonResponse({ ...TARGET, status: 'suspended' }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });
});

describe('useReactivateUser (TG-78, TG-690)', () => {
  const SUSPENDED = makeAdminUser(1, {
    status: 'suspended',
    suspension: {
      reason: 'spam',
      at: '2026-11-30T10:00:00Z',
      by: OTHER.id,
      by_display_name: 'Ada',
    },
  });

  async function seedSuspended() {
    const { adminUserKeys } = loadKeys();
    const data = cacheOf(makeAdminUserPage([OTHER, SUSPENDED], null));
    client.setQueryData(adminUserKeys.list({ status: 'suspended' }), data);
    return { adminUserKeys, data };
  }

  it('changes the row at once to active without suspension, before the API answers', async () => {
    const { adminUserKeys } = await seedSuspended();
    const answer = deferredResponse();
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => answer.response);
    const { useReactivateUser } = loadMutations();

    const { result } = await renderHook(() => useReactivateUser(), { wrapper });
    await act(async () => {
      result.current.mutate({ userId: SUSPENDED.id });
    });

    await waitFor(() =>
      expect(
        rowIn(
          client.getQueryData<Cache>(adminUserKeys.list({ status: 'suspended' })),
          SUSPENDED.id,
        ),
      ).toMatchObject({ status: 'active', suspension: null }),
    );
    expect(
      rowIn(client.getQueryData<Cache>(adminUserKeys.list({ status: 'suspended' })), OTHER.id),
    ).toEqual(OTHER);
    const request = fetchSpy.mock.calls[0]?.[0] as Request;
    expect(request.method).toBe('DELETE');
    expect(new URL(request.url).pathname).toBe(`/api/admin/users/${SUSPENDED.id}/suspension`);

    answer.answer(jsonResponse({ ...SUSPENDED, status: 'active', suspension: null }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('restores the exact snapshot and gives an AppError when the API fails', async () => {
    const { adminUserKeys, data } = await seedSuspended();
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(409, 'ACCOUNT_NOT_SUSPENDABLE'));
    const { useReactivateUser } = loadMutations();

    const { result } = await renderHook(() => useReactivateUser(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ userId: SUSPENDED.id }).catch(() => undefined);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'ACCOUNT_NOT_SUSPENDABLE', status: 409 });
    expect(client.getQueryData(adminUserKeys.list({ status: 'suspended' }))).toEqual(data);
  });

  it('invalidates the admin users queries when it ends, on success and on error', async () => {
    const { adminUserKeys } = await seedSuspended();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const { useReactivateUser } = loadMutations();
    const { result } = await renderHook(() => useReactivateUser(), { wrapper });

    fetchSpy.mockImplementation(async () =>
      jsonResponse({ ...SUSPENDED, status: 'active', suspension: null }),
    );
    await act(async () => {
      await result.current.mutateAsync({ userId: SUSPENDED.id });
    });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: adminUserKeys.all }),
    );

    invalidate.mockClear();
    fetchSpy.mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));
    await act(async () => {
      await result.current.mutateAsync({ userId: SUSPENDED.id }).catch(() => undefined);
    });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: adminUserKeys.all }),
    );
  });
});
