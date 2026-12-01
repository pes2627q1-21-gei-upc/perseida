import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeReport, makeReportPage } from '../../../../__mocks__/reports';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import { useReportsQueue, useResolveReport } from './useReportsQueue';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const REPORT_ID = makeReport(1).id;
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

/** Records every request and answers with `respond`. */
function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      url: new URL(request.url),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('useReportsQueue (TG-80 criteris 5 i 6)', () => {
  it('loads the first page with the status and the type of content, and no cursor', async () => {
    const calls = mockFetch(() => jsonResponse(makeReportPage([makeReport(1)])));

    const { result } = await renderHook(
      () => useReportsQueue({ status: 'reviewed', contentType: 'outing' }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages[0]?.items).toEqual([makeReport(1)]);
    expect(calls[0]?.url.pathname).toBe('/api/admin/reports');
    expect(calls[0]?.url.searchParams.get('status')).toBe('reviewed');
    expect(calls[0]?.url.searchParams.get('content_type')).toBe('outing');
    expect(calls[0]?.url.searchParams.has('cursor')).toBe(false);
  });

  it('asks for every type of content when none is chosen', async () => {
    const calls = mockFetch(() => jsonResponse(makeReportPage([])));

    const { result } = await renderHook(() => useReportsQueue({ status: 'pending' }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]?.url.searchParams.get('status')).toBe('pending');
    expect(calls[0]?.url.searchParams.has('content_type')).toBe(false);
  });

  it('has no next page when the last one has no next_cursor', async () => {
    mockFetch(() => jsonResponse(makeReportPage([makeReport(1)], null)));

    const { result } = await renderHook(() => useReportsQueue({ status: 'pending' }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hasNextPage).toBe(false);
  });

  it('asks for the next page with the next_cursor of the previous one, keeping the filters', async () => {
    const calls = mockFetch(({ url }) =>
      url.searchParams.get('cursor') === 'c1'
        ? jsonResponse(makeReportPage([makeReport(2)], null))
        : jsonResponse(makeReportPage([makeReport(1)], 'c1')),
    );

    const { result } = await renderHook(
      () => useReportsQueue({ status: 'pending', contentType: 'post' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.data?.pages.flatMap((page) => page.items)).toEqual([
      makeReport(1),
      makeReport(2),
    ]);
    expect(calls[1]?.url.searchParams.get('cursor')).toBe('c1');
    expect(calls[1]?.url.searchParams.get('status')).toBe('pending');
    expect(calls[1]?.url.searchParams.get('content_type')).toBe('post');
    expect(result.current.hasNextPage).toBe(false);
  });

  it('makes a new query, from the first page, when a filter changes', async () => {
    const calls = mockFetch(({ url }) =>
      jsonResponse(
        url.searchParams.get('status') === 'dismissed'
          ? makeReportPage([makeReport(9, { status: 'dismissed' })])
          : makeReportPage([makeReport(1)], 'c1'),
      ),
    );
    const { result, rerender } = await renderHook(
      (props: { status: 'pending' | 'dismissed' }) => useReportsQueue(props),
      { wrapper, initialProps: { status: 'pending' } },
    );
    await waitFor(() => expect(result.current.data?.pages[0]?.items).toEqual([makeReport(1)]));

    await rerender({ status: 'dismissed' });

    await waitFor(() =>
      expect(result.current.data?.pages[0]?.items).toEqual([
        makeReport(9, { status: 'dismissed' }),
      ]),
    );
    expect(result.current.data?.pages).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('status')).toBe('dismissed');
    expect(calls[1]?.url.searchParams.has('cursor')).toBe(false);
  });

  it('returns the problem+json as an AppError and does not retry a final error', async () => {
    const calls = mockFetch(() => problemResponse(403, 'INSUFFICIENT_ROLE'));

    const { result } = await renderHook(() => useReportsQueue({ status: 'pending' }), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error?.code).toBe('INSUFFICIENT_ROLE');
    expect(calls).toHaveLength(1);
  });
});

/**
 * The queue as a screen reads it. TanStack Query only renders the hook again for the properties
 * read while it runs, so `data` and `isSuccess` are read here and not later from `result.current`:
 * the test must not depend on `notifyOnChangeProps: 'all'`.
 */
function useWatchedQueue() {
  const queue = useReportsQueue({ status: 'pending' });
  void queue.data;
  void queue.isSuccess;
  return queue;
}

describe('useResolveReport (TG-80 criteri 7)', () => {
  it.each(['reviewed', 'dismissed'] as const)(
    'resolves the report as %s and fetches the queue again',
    async (status) => {
      let resolved = false;
      const calls = mockFetch(({ method }) => {
        if (method === 'PATCH') {
          resolved = true;
          return jsonResponse(makeReport(1, { status }));
        }
        return jsonResponse(makeReportPage(resolved ? [] : [makeReport(1)]));
      });
      const queue = await renderHook(() => useWatchedQueue(), { wrapper });
      await waitFor(() => expect(queue.result.current.isSuccess).toBe(true));

      const { result } = await renderHook(() => useResolveReport(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({ reportId: REPORT_ID, status });
      });

      const patch = calls.find((call) => call.method === 'PATCH');
      expect(patch?.url.pathname).toBe(`/api/admin/reports/${REPORT_ID}`);
      expect(patch?.body).toEqual({ status });
      await waitFor(() => expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2));
      await waitFor(() => expect(queue.result.current.data?.pages[0]?.items).toEqual([]));
    },
  );

  it('rejects with the AppError of the server (409, already resolved)', async () => {
    mockFetch(() => problemResponse(409, 'REPORT_ALREADY_RESOLVED'));

    const { result } = await renderHook(() => useResolveReport(), { wrapper });
    let error: unknown;
    await act(async () => {
      error = await result.current
        .mutateAsync({ reportId: REPORT_ID, status: 'reviewed' })
        .catch((e: unknown) => e);
    });

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('REPORT_ALREADY_RESOLVED');
  });

  it('fetches the queue again when the server refuses the resolution (409), so the stale row goes', async () => {
    let gets = 0;
    const calls = mockFetch(({ method }) => {
      if (method === 'PATCH') return problemResponse(409, 'REPORT_ALREADY_RESOLVED');
      gets += 1;
      return jsonResponse(makeReportPage(gets === 1 ? [makeReport(1)] : []));
    });
    const queue = await renderHook(() => useWatchedQueue(), { wrapper });
    await waitFor(() => expect(queue.result.current.isSuccess).toBe(true));

    const { result } = await renderHook(() => useResolveReport(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ reportId: REPORT_ID, status: 'reviewed' })
        .catch(() => undefined);
    });

    await waitFor(() => expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2));
    await waitFor(() => expect(queue.result.current.data?.pages[0]?.items).toEqual([]));
  });
});
