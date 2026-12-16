import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  makeModerationReview,
  makeModerationReviewPage,
} from '../../../../__mocks__/moderationReviews';
import { saveTokens } from '../../auth/tokenStorage';
import { useModerationReviews, useResolveModerationReview } from './useModerationReviews';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

interface Call {
  method: string;
  url: URL;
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

describe('useModerationReviews (TG-812 criteri 2)', () => {
  it('loads the queue and fetches the next page with next_cursor', async () => {
    const first = makeModerationReviewPage([makeModerationReview(1)], 'cur-1');
    const second = makeModerationReviewPage([makeModerationReview(2)], null);
    const calls = mockFetch((call) =>
      jsonResponse(call.url.searchParams.get('cursor') === 'cur-1' ? second : first),
    );

    const { result } = await renderHook(() => useModerationReviews({}), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages).toHaveLength(1);
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.hasNextPage).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it('retries once on transient errors and does not retry on 403', async () => {
    let calls = 0;
    mockFetch(() => {
      calls += 1;
      return problemResponse(503, 'SERVICE_UNAVAILABLE');
    });

    const { result } = await renderHook(
      () => useModerationReviews({ contentType: 'direct_message' }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toBe(2);

    calls = 0;
    mockFetch(() => {
      calls += 1;
      return problemResponse(403, 'INSUFFICIENT_ROLE');
    });

    const { result: forbidden } = await renderHook(
      () => useModerationReviews({ contentType: 'post' }),
      {
        wrapper,
      },
    );

    await waitFor(() => expect(forbidden.current.isError).toBe(true));
    expect(calls).toBe(1);
  });
});

describe('useResolveModerationReview (TG-812 criteris 3 i 4)', () => {
  it('invalidates the queue both after success and after a 409 conflict', async () => {
    const page = makeModerationReviewPage([makeModerationReview(1)]);
    let shouldConflict = false;
    const calls = mockFetch((call) => {
      if (call.method === 'GET') return jsonResponse(page);
      if (shouldConflict) return problemResponse(409, 'MODERATION_REVIEW_CONFLICT');
      return new Response(null, { status: 204 });
    });

    const { result: queue } = await renderHook(() => useModerationReviews({}), { wrapper });
    await waitFor(() => expect(queue.current.isSuccess).toBe(true));

    const { result: resolve } = await renderHook(() => useResolveModerationReview(), { wrapper });

    await act(async () => {
      await resolve.current.mutateAsync({ reviewId: 1, decision: 'approve' });
    });

    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBe(2));

    shouldConflict = true;
    await act(async () => {
      await resolve.current.mutateAsync({ reviewId: 1, decision: 'reject' }).catch(() => undefined);
    });

    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBe(3));
  });
});
