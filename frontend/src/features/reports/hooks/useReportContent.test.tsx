import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeReport } from '../../../../__mocks__/reports';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import { useReportContent } from './useReportContent';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const CONTENT_ID = makeReport(1).content_id;
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function mockFetch(respond: (request: Request, body: unknown) => Response) {
  const calls: { method: string; pathname: string; body: unknown }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ method: request.method, pathname: new URL(request.url).pathname, body });
    return respond(request, body);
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

describe('useReportContent (TG-80 criteri 1)', () => {
  it('sends the report and resolves with the created one', async () => {
    const created = makeReport(1, { reason: 'offensive' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const { result } = await renderHook(() => useReportContent(), { wrapper });

    let report;
    await act(async () => {
      report = await result.current.mutateAsync({
        contentType: 'post',
        contentId: CONTENT_ID,
        reason: 'offensive',
        details: 'No és adequat',
      });
    });

    expect(report).toEqual(created);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      pathname: '/api/reports',
      body: {
        content_type: 'post',
        content_id: CONTENT_ID,
        reason: 'offensive',
        details: 'No és adequat',
      },
    });
  });

  it('rejects with the AppError of the problem+json, so the dialog can say why', async () => {
    const calls = mockFetch(() => problemResponse(409, 'ALREADY_REPORTED'));
    const { result } = await renderHook(() => useReportContent(), { wrapper });

    const failure = await act(async () =>
      result.current
        .mutateAsync({ contentType: 'outing', contentId: CONTENT_ID, reason: 'spam' })
        .catch((error: unknown) => error),
    );

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'ALREADY_REPORTED', status: 409 });
    await waitFor(() => expect(result.current.error?.code).toBe('ALREADY_REPORTED'));
    // A mutation is not retried: sending a report twice would be worse than failing once.
    expect(calls).toHaveLength(1);
  });
});
