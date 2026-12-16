// TG-66 (review of the PR 3): an edit queued after a network failure, with connection, is sent by
// the outbox by itself: nothing else (the connection, the app coming back) would trigger it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { myOuting } from '../../../../__mocks__/outings';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { currentUserKeys } from '../../auth/currentUserKeys';
import { saveTokens } from '../../auth/tokenStorage';
import { registerOutingExecutors } from '../outbox';
import { useUpdateOuting } from './useOutings';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('../../../shared/ui/Toast', () => ({ showToast: jest.fn() }));

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(async () => {
  client = new QueryClient();
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  registerOutingExecutors();
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

it('the outbox sends the queued edit at once when there is connection', async () => {
  let failures = 1;
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (failures > 0) {
      failures -= 1;
      throw new TypeError('Network request failed');
    }
    return jsonResponse({ ...myOuting, title: 'Nou' });
  });
  const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

  await act(async () => {
    result.current.mutate({ title: 'Nou' });
  });

  await waitFor(() => expect(result.current.data).toBeNull());
  const patches = () =>
    fetchSpy.mock.calls.map(([input]) => input as Request).filter((r) => r.method === 'PATCH');
  await waitFor(() => expect(patches()).toHaveLength(2));
  const [direct, queued] = patches();
  expect(new URL(queued!.url).pathname).toBe(`/api/outings/${myOuting.id}`);
  expect(await queued!.json()).toEqual(await direct!.json());
});
