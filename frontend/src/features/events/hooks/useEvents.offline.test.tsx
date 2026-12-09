/** TG-66 (review de la PR #239): without connection a screen must not read as empty. */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useActiveEvents } from './useEvents';

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

describe('useActiveEvents without connection (TG-66)', () => {
  it('fails with NETWORK_ERROR when nothing is loaded', async () => {
    onlineManager.setOnline(false);

    const { result } = await renderHook(() => useActiveEvents(), { wrapper });

    expect(result.current.error?.code).toBe('NETWORK_ERROR');
  });
});
