/**
 * TG-793 (TG-66 PR 5a): the wiring of the persisted query cache at start. On a cold start the
 * cache of the first person found is restored; once the person is known (and the session is
 * ready) the query cache is persisted for that person, and the subscription is replaced when the
 * person changes. A failing restore must never break the app: the cache is an optimisation.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  evictRestored,
  findCachedUserId,
  persistQueries,
  restoreQueries,
} from './queryPersistence';
import { useQueryPersistence } from './useQueryPersistence';

jest.mock('./queryPersistence', () => ({
  evictRestored: jest.fn(),
  findCachedUserId: jest.fn(),
  restoreQueries: jest.fn(),
  persistQueries: jest.fn(),
}));

const mockedEvictRestored = evictRestored as jest.MockedFunction<typeof evictRestored>;
const mockedFindCachedUserId = findCachedUserId as jest.MockedFunction<typeof findCachedUserId>;
const mockedRestoreQueries = restoreQueries as jest.MockedFunction<typeof restoreQueries>;
const mockedPersistQueries = persistQueries as jest.MockedFunction<typeof persistQueries>;

let queryClient: QueryClient;

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  queryClient = new QueryClient();
  mockedEvictRestored.mockReset();
  mockedFindCachedUserId.mockReset();
  mockedRestoreQueries.mockReset();
  mockedPersistQueries.mockReset();
  mockedFindCachedUserId.mockResolvedValue(null);
  mockedRestoreQueries.mockResolvedValue(undefined);
  mockedPersistQueries.mockReturnValue(() => undefined);
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('useQueryPersistence (TG-793)', () => {
  it('neither restores nor persists while the session is not ready', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');

    await renderHook(() => useQueryPersistence(false, 'u1'), {
      wrapper: wrapperFor(queryClient),
    });

    expect(mockedRestoreQueries).not.toHaveBeenCalled();
    expect(mockedPersistQueries).not.toHaveBeenCalled();
  });

  it('on a cold start without a person, restores the cached person before any persist', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');

    await renderHook(() => useQueryPersistence(true, undefined), {
      wrapper: wrapperFor(queryClient),
    });

    await waitFor(() => expect(mockedRestoreQueries).toHaveBeenCalledTimes(1));
    expect(mockedFindCachedUserId).toHaveBeenCalledTimes(1);
    expect(mockedRestoreQueries).toHaveBeenCalledWith(queryClient, 'u1');
    expect(mockedPersistQueries).not.toHaveBeenCalled();
  });

  it('persists once the person arrives, and unsubscribes on unmount', async () => {
    const unsubscribe = jest.fn();
    mockedPersistQueries.mockReturnValue(unsubscribe);

    const { rerender, unmount } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    expect(mockedPersistQueries).not.toHaveBeenCalled();

    await rerender({ id: 'u1' });
    await rerender({ id: 'u1' });

    expect(mockedPersistQueries).toHaveBeenCalledTimes(1);
    expect(mockedPersistQueries).toHaveBeenCalledWith(queryClient, 'u1');
    expect(unsubscribe).not.toHaveBeenCalled();

    await act(async () => unmount());

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('persists without restoring when no cached person exists', async () => {
    mockedFindCachedUserId.mockResolvedValue(null);

    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    await waitFor(() => expect(mockedFindCachedUserId).toHaveBeenCalledTimes(1));

    await rerender({ id: 'u1' });

    expect(mockedRestoreQueries).not.toHaveBeenCalled();
    expect(mockedPersistQueries).toHaveBeenCalledTimes(1);
    expect(mockedPersistQueries).toHaveBeenCalledWith(queryClient, 'u1');
  });

  it('replaces the subscription when the person changes, without mixing persons', async () => {
    const unsubscribeU1 = jest.fn();
    const unsubscribeU2 = jest.fn();
    mockedPersistQueries.mockReturnValueOnce(unsubscribeU1).mockReturnValueOnce(unsubscribeU2);

    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: 'u1' as string | undefined } },
    );
    expect(mockedPersistQueries).toHaveBeenNthCalledWith(1, queryClient, 'u1');

    await rerender({ id: 'u2' });

    expect(unsubscribeU1).toHaveBeenCalledTimes(1);
    expect(unsubscribeU2).not.toHaveBeenCalled();
    expect(mockedPersistQueries).toHaveBeenCalledTimes(2);
    expect(mockedPersistQueries).toHaveBeenNthCalledWith(2, queryClient, 'u2');
  });

  it('still persists when restoring the cache fails, and raises no error', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');
    mockedRestoreQueries.mockRejectedValue(new Error('sqlite unavailable'));

    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    await waitFor(() => expect(mockedRestoreQueries).toHaveBeenCalledTimes(1));

    await rerender({ id: 'u1' });

    expect(mockedPersistQueries).toHaveBeenCalledTimes(1);
    expect(mockedPersistQueries).toHaveBeenCalledWith(queryClient, 'u1');
  });
});

describe('restored data of another person (TG-66 criteri 7, review de la PR #271)', () => {
  it('evicts what was restored, before persisting, when users.me answers with somebody else', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');
    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    await waitFor(() => expect(mockedRestoreQueries).toHaveBeenCalledWith(queryClient, 'u1'));

    await rerender({ id: 'u2' });

    expect(mockedEvictRestored).toHaveBeenCalledWith(queryClient);
    expect(mockedEvictRestored.mock.invocationCallOrder[0]).toBeLessThan(
      mockedPersistQueries.mock.invocationCallOrder[0]!,
    );
  });

  it('keeps what was restored when users.me answers with the same person', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');
    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    await waitFor(() => expect(mockedRestoreQueries).toHaveBeenCalledWith(queryClient, 'u1'));

    await rerender({ id: 'u1' });

    expect(mockedEvictRestored).not.toHaveBeenCalled();
    expect(mockedPersistQueries).toHaveBeenCalledWith(queryClient, 'u1');
  });

  // Review de la PR #271: restoring also hydrates users.me, so the id of the restored person shows up
  // first (undefined -> u1) and only then the one the server confirms (u1 -> u2).
  it('evicts what was restored when the hydrated person is not the one the server confirms', async () => {
    mockedFindCachedUserId.mockResolvedValue('u1');
    const { rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useQueryPersistence(true, id),
      { wrapper: wrapperFor(queryClient), initialProps: { id: undefined } },
    );
    await waitFor(() => expect(mockedRestoreQueries).toHaveBeenCalledWith(queryClient, 'u1'));
    await rerender({ id: 'u1' });
    expect(mockedEvictRestored).not.toHaveBeenCalled();

    await rerender({ id: 'u2' });

    expect(mockedEvictRestored).toHaveBeenCalledTimes(1);
    expect(mockedEvictRestored.mock.invocationCallOrder[0]).toBeLessThan(
      mockedPersistQueries.mock.invocationCallOrder[1]!,
    );
    expect(mockedPersistQueries).toHaveBeenLastCalledWith(queryClient, 'u2');
  });
});
