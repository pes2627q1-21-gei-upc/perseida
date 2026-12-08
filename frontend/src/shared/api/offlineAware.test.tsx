/**
 * TG-66 (review de la PR #239): with the onlineManager connected, TanStack Query pauses what it
 * cannot ask for. A query without data must read as a network error, and a mutation must run.
 */
import { onlineManager, QueryClientProvider, QueryClient, useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { offlineAware } from './offlineAware';
import { queryClient } from './queryClient';

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

const useThing = () =>
  offlineAware(useQuery({ queryKey: ['thing'], queryFn: async () => 'fresh' }));

describe('offlineAware (TG-66)', () => {
  it('reads as a network error without connection and without data', async () => {
    onlineManager.setOnline(false);

    const { result } = await renderHook(useThing, { wrapper });

    expect(result.current.isError).toBe(true);
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toMatchObject({ code: 'NETWORK_ERROR', retryable: true });
  });

  it('keeps showing the data already loaded without connection', async () => {
    client.setQueryData(['thing'], 'cached');
    onlineManager.setOnline(false);

    const { result } = await renderHook(useThing, { wrapper });

    expect(result.current.data).toBe('cached');
    expect(result.current.isError).toBe(false);
  });

  it('leaves the result alone with connection', async () => {
    const { result } = await renderHook(useThing, { wrapper });

    await waitFor(() => expect(result.current.data).toBe('fresh'));
    expect(result.current.isError).toBe(false);
  });
});

describe('queryClient (TG-66)', () => {
  it('runs the mutations also without connection, so they fail instead of waiting paused', () => {
    expect(queryClient.getDefaultOptions().mutations?.networkMode).toBe('always');
  });
});
