// TG-66: a write of the outings that goes to the outbox resolves null and says so in the toast.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { myOuting } from '../../../../__mocks__/outings';
import { mockUserProfile } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import { enqueue } from '../../../shared/offline/outbox';
import { showToast } from '../../../shared/ui/Toast';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { outingKeys, useCreateOuting, useDeleteOuting, useUpdateOuting } from './useOutings';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

// The toast has its own tests: here only that the hook asks for it.
jest.mock('../../../shared/ui/Toast', () => ({ showToast: jest.fn() }));

const draft = {
  title: 'Perseides',
  description: '',
  starts_at: '2099-08-12T20:00:00Z',
  ends_at: '2099-08-13T02:00:00Z',
  location: { latitude: 42.05, longitude: 0.73 },
};

let client: QueryClient;
let answer: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const saved = () => i18n.t('offline.saved');

/** Runs the write offline and returns how to read what `mutateAsync` resolved with. */
async function whenQueued<V>(
  useHook: () => { mutateAsync: (variables: V) => Promise<unknown> },
  variables: V,
) {
  onlineManager.setOnline(false);
  const { result } = await renderHook(useHook, { wrapper });
  let resolved: unknown = 'not yet';
  await act(async () => {
    result.current.mutateAsync(variables).then(
      (value) => (resolved = value),
      (error: unknown) => (resolved = error),
    );
  });
  await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
  return () => resolved;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(outingKeys.detail(myOuting.id), myOuting);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => jsonResponse(myOuting, 201);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(input as Request));
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('the notice of a queued outing (TG-66)', () => {
  it('creating offline resolves null and says it was saved to send later', async () => {
    const resolved = await whenQueued(() => useCreateOuting(), draft);

    await waitFor(() => expect(resolved()).toBeNull());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(saved());
  });

  it('editing offline resolves null and says it was saved to send later', async () => {
    const resolved = await whenQueued(() => useUpdateOuting(myOuting.id), { title: 'Nou' });

    await waitFor(() => expect(resolved()).toBeNull());
    expect(showToast).toHaveBeenCalledWith(saved());
  });

  it('deleting offline resolves null and says it was saved to send later', async () => {
    const resolved = await whenQueued(() => useDeleteOuting(), myOuting.id);

    await waitFor(() => expect(resolved()).toBeNull());
    expect(showToast).toHaveBeenCalledWith(saved());
  });

  it('says it too when it is queued after a network failure', async () => {
    answer = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      result.current.mutate(draft);
    });

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(saved()));
  });

  it('says nothing when the API takes the outing at once', async () => {
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(draft);
    });

    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('a queued write of an outing leaves the cache as the person sees it (TG-66)', () => {
  const listKey = outingKeys.list({ mine: true });
  const detailKey = outingKeys.detail(myOuting.id);

  beforeEach(() => {
    client.setQueryData(listKey, { pages: [{ outings: [myOuting] }], pageParams: [undefined] });
  });

  // A refetch now would bring the server as it was and undo the change made at once.
  it.each([
    ['creating', () => whenQueued(() => useCreateOuting(), draft)],
    ['editing', () => whenQueued(() => useUpdateOuting(myOuting.id), { title: 'Nou' })],
    ['deleting', () => whenQueued(() => useDeleteOuting(), myOuting.id)],
  ])('%s offline does not invalidate the lists or the detail', async (_name, write) => {
    const resolved = await write();

    await waitFor(() => expect(resolved()).toBeNull());
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(detailKey)?.isInvalidated ?? false).toBe(false);
  });

  it('editing after a network failure with connection does not invalidate them either', async () => {
    answer = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => {
      result.current.mutate({ title: 'Nou' });
    });

    await waitFor(() => expect(result.current.data).toBeNull());
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(false);
  });
});
