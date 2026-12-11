import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { ReactNode } from 'react';

import { useSeenStories } from './useSeenStories';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
  };
});

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient();
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
});

describe('useSeenStories', () => {
  it('gives what this person had already seen', async () => {
    await SecureStore.setItemAsync('perseida.seenStories.user-a', 's1');

    const { result } = await renderHook(() => useSeenStories('user-a'), { wrapper });

    // Until it is read, nothing is known: no story may be shown as new by mistake.
    await waitFor(() => expect(result.current.seen).toEqual(new Set(['s1'])));
  });

  it('marks a story as seen and saves it', async () => {
    const { result } = await renderHook(() => useSeenStories('user-b'), { wrapper });
    await waitFor(() => expect(result.current.seen).toEqual(new Set()));

    await act(() => result.current.markSeen('s2'));

    await waitFor(() => expect(result.current.seen).toEqual(new Set(['s2'])));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('perseida.seenStories.user-b', 's2');
  });

  it('does nothing until it is known who the person is', async () => {
    const { result } = await renderHook(() => useSeenStories(undefined), { wrapper });

    await act(() => result.current.markSeen('s1'));

    expect(result.current.seen).toBeUndefined();
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });
});
