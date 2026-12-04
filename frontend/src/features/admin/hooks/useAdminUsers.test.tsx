import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeAdminUser, makeAdminUserPage } from '../../../../__mocks__/adminUsers';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import type { AdminUsersFilters } from '../api/adminUsers';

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
const load = (): typeof import('./useAdminUsers') => require('./useAdminUsers');

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

interface Call {
  url: URL;
  auth: string | null;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const call = { url: new URL(request.url), auth: request.headers.get('authorization') };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  client.clear();
  await clearTokens();
  jest.restoreAllMocks();
});

describe('adminUserKeys (TG-78, TG-690)', () => {
  it('centralises the query keys and the filters are part of the list key', async () => {
    const { adminUserKeys } = load();

    expect(adminUserKeys.all).toEqual(['admin', 'users']);
    expect(adminUserKeys.list({ q: 'ana' })).toEqual(['admin', 'users', 'list', { q: 'ana' }]);
    expect(adminUserKeys.list({ q: 'ana' })).not.toEqual(adminUserKeys.list({ q: 'bob' }));
  });
});

describe('useAdminUsers (TG-78, TG-690)', () => {
  it('loads the first page without cursor and with the session', async () => {
    const calls = mockFetch(() => jsonResponse(makeAdminUserPage([makeAdminUser(1)], 'c1')));
    const { useAdminUsers } = load();

    const { result } = await renderHook(() => useAdminUsers({}), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages[0]?.items).toEqual([makeAdminUser(1)]);
    expect(calls[0]?.url.pathname).toBe('/api/admin/users');
    expect(calls[0]?.url.searchParams.has('cursor')).toBe(false);
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('fetchNextPage asks with the next_cursor of the last page', async () => {
    const calls = mockFetch(({ url }) =>
      url.searchParams.get('cursor') === 'c1'
        ? jsonResponse(makeAdminUserPage([makeAdminUser(2)], null))
        : jsonResponse(makeAdminUserPage([makeAdminUser(1)], 'c1')),
    );
    const { useAdminUsers } = load();

    const { result } = await renderHook(() => useAdminUsers({}), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(calls[1]?.url.searchParams.get('cursor')).toBe('c1');
    expect(result.current.data?.pages.flatMap((page) => page.items)).toEqual([
      makeAdminUser(1),
      makeAdminUser(2),
    ]);
  });

  it('has no next page when next_cursor is null', async () => {
    mockFetch(() => jsonResponse(makeAdminUserPage([makeAdminUser(1)], null)));
    const { useAdminUsers } = load();

    const { result } = await renderHook(() => useAdminUsers({}), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hasNextPage).toBe(false);
  });

  it('asks again when the filters change (q, status or role)', async () => {
    const calls = mockFetch(() => jsonResponse(makeAdminUserPage([makeAdminUser(1)])));
    const { useAdminUsers } = load();

    const { result, rerender } = await renderHook(
      (filters: AdminUsersFilters) => useAdminUsers(filters),
      { wrapper, initialProps: {} as AdminUsersFilters },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await rerender({ q: 'ana' });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.url.searchParams.get('q')).toBe('ana');

    await rerender({ q: 'ana', status: 'suspended' });
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]?.url.searchParams.get('status')).toBe('suspended');

    await rerender({ q: 'ana', status: 'suspended', role: 'admin' });
    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls[3]?.url.searchParams.get('role')).toBe('admin');
  });

  it('retries a transient error once and then shows it as an AppError', async () => {
    const calls = mockFetch(() => problemResponse(503, 'DATABASE_UNAVAILABLE'));
    const { useAdminUsers } = load();

    const { result } = await renderHook(() => useAdminUsers({}), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error).toMatchObject({ code: 'DATABASE_UNAVAILABLE', retryable: true });
    expect(calls).toHaveLength(2);
  });

  it('does not retry an error that is not transient', async () => {
    const calls = mockFetch(() => problemResponse(403, 'INSUFFICIENT_ROLE'));
    const { useAdminUsers } = load();

    const { result } = await renderHook(() => useAdminUsers({}), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.code).toBe('INSUFFICIENT_ROLE');
    expect(calls).toHaveLength(1);
  });
});
