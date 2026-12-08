/**
 * TG-66 (review de la PR #272): a change kept offline is not a read from the server, so the cached
 * data keeps the time it was read.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { myOuting, otherOuting, outingPage } from '../../../../__mocks__/outings';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { enqueue } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { changePosts, postKeys } from '../../posts/hooks/usePosts';
import { outingKeys, useDeleteOuting, useUpdateOuting } from './useOutings';

jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

const READ_AT = Date.parse('2026-12-01T10:00:00Z');
const listKey = outingKeys.list({ mine: true });
const detailKey = outingKeys.detail(myOuting.id);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(detailKey, myOuting, { updatedAt: READ_AT });
  client.setQueryData(
    listKey,
    { pages: [outingPage([myOuting, otherOuting])], pageParams: [undefined] },
    { updatedAt: READ_AT },
  );
  onlineManager.setOnline(false);
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
});

const readAt = (key: readonly unknown[]) => client.getQueryState(key)?.dataUpdatedAt;

describe('changes kept offline keep the time of the read (TG-66)', () => {
  it('an edited outing', async () => {
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => result.current.mutate({ title: 'Nou' }));

    await waitFor(() => expect(enqueue).toHaveBeenCalled());
    await waitFor(() => expect(client.getQueryData(detailKey)).toMatchObject({ title: 'Nou' }));
    expect(readAt(detailKey)).toBe(READ_AT);
  });

  it('a list an outing was deleted from', async () => {
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => result.current.mutate(myOuting.id));

    await waitFor(() => expect(client.getQueryData(detailKey)).toBeUndefined());
    expect(readAt(listKey)).toBe(READ_AT);
  });

  it('a changed list of posts', () => {
    const key = postKeys.list('e1');
    client.setQueryData(
      key,
      { pages: [{ items: [], next_cursor: null }], pageParams: [undefined] },
      { updatedAt: READ_AT },
    );

    changePosts(client, 'e1', (items) => items);
    changePosts(client, 'e1', () => []);

    expect(readAt(key)).toBe(READ_AT);
  });
});
