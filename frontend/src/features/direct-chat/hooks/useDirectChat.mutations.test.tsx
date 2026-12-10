import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { wipeOfflineDb } from '../../../shared/offline/db';
import { enqueue, list } from '../../../shared/offline/outbox';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { publicUserKeys } from '../../profile/hooks/usePublicUser';
import { blockUser, openConversation, unblockUser } from '../api/directChat';
import { directChatKeys, useBlockUser, useOpenConversation, useUnblockUser } from './useDirectChat';

jest.mock('../api/directChat', () => ({
  blockUser: jest.fn(),
  openConversation: jest.fn(),
  unblockUser: jest.fn(),
}));

const OTHER = '01900000-0000-7000-8000-000000000004';
const OTHER_QUERY = ['unrelated', 'data'];
let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(directChatKeys.conversations, []);
  client.setQueryData(OTHER_QUERY, ['kept']);
  jest.clearAllMocks();
});
afterEach(async () => {
  client.clear();
  await wipeOfflineDb();
});

describe('TG-65 criteria 2, 10 and 12: direct-chat mutations', () => {
  it.each([
    ['opening', useOpenConversation, jest.mocked(openConversation), { id: 'conversation' }],
    ['blocking', useBlockUser, jest.mocked(blockUser), undefined],
    ['unblocking', useUnblockUser, jest.mocked(unblockUser), undefined],
  ] as const)(
    '%s calls the matching API and invalidates only the inbox on success',
    async (_name, useMutation, api, response) => {
      api.mockResolvedValue(response as never);
      const { result, unmount } = await renderHook(() => useMutation(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync(OTHER);
      });
      expect(api).toHaveBeenCalledTimes(1);
      expect(api.mock.calls[0]?.[0]).toBe(OTHER);
      expect(client.getQueryState(directChatKeys.conversations)?.isInvalidated).toBe(true);
      expect(client.getQueryState(OTHER_QUERY)?.isInvalidated).toBe(false);
      await unmount();
    },
  );

  it.each([
    ['opening', useOpenConversation, jest.mocked(openConversation)],
    ['blocking', useBlockUser, jest.mocked(blockUser)],
    ['unblocking', useUnblockUser, jest.mocked(unblockUser)],
  ] as const)(
    '%s preserves the failure and does not invalidate the inbox',
    async (_name, useMutation, api) => {
      const error = new Error('Synthetic API failure');
      api.mockRejectedValue(error);
      const { result, unmount } = await renderHook(() => useMutation(), { wrapper });
      await act(async () => {
        await expect(result.current.mutateAsync(OTHER)).rejects.toBe(error);
      });
      expect(client.getQueryState(directChatKeys.conversations)?.isInvalidated).toBe(false);
      expect(client.getQueryState(OTHER_QUERY)?.isInvalidated).toBe(false);
      await unmount();
    },
  );
});

describe('TG-62: blocking removes the follows (the server deletes them)', () => {
  it('invalidates the own follows and the public profile of the blocked user, and no other profile', async () => {
    jest.mocked(blockUser).mockResolvedValue(undefined);
    client.setQueryData(['follows', 'me', 'ids'], [OTHER]);
    client.setQueryData(['follows', 'me', 'counts'], { followers: 1, following: 1 });
    client.setQueryData(publicUserKeys.one(OTHER), { id: OTHER });
    client.setQueryData(publicUserKeys.one('someone-else'), { id: 'someone-else' });
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(OTHER);
    });

    expect(client.getQueryState(['follows', 'me', 'ids'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['follows', 'me', 'counts'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(publicUserKeys.one(OTHER))?.isInvalidated).toBe(true);
    expect(client.getQueryState(publicUserKeys.one('someone-else'))?.isInvalidated).toBe(false);
    await unmount();
  });

  it('invalidates the lists of followers and followed, where the blocked user may be (TG-62 fix 9)', async () => {
    jest.mocked(blockUser).mockResolvedValue(undefined);
    client.setQueryData(['follows', 'list', 'followers', 'owner'], { pages: [], pageParams: [] });
    client.setQueryData(['follows', 'list', 'following', 'owner'], { pages: [], pageParams: [] });
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(OTHER);
    });

    expect(client.getQueryState(['follows', 'list', 'followers', 'owner'])?.isInvalidated).toBe(
      true,
    );
    expect(client.getQueryState(['follows', 'list', 'following', 'owner'])?.isInvalidated).toBe(
      true,
    );
    await unmount();
  });

  it('does not invalidate the follows when blocking fails', async () => {
    jest.mocked(blockUser).mockRejectedValue(new Error('Synthetic API failure'));
    client.setQueryData(['follows', 'me', 'ids'], [OTHER]);
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(OTHER)).rejects.toThrow();
    });

    expect(client.getQueryState(['follows', 'me', 'ids'])?.isInvalidated).toBe(false);
    await unmount();
  });
});

describe('TG-62: blocking also drops the follows still waiting in the outbox', () => {
  const ME = '01900000-0000-7000-8000-000000000001';
  const THIRD = '01900000-0000-7000-8000-000000000005';
  const follow = (userId: string, following: boolean) => ({
    kind: 'follow.set',
    resourceKey: `user:${userId}`,
    payload: { user_id: userId, following },
    supersede: true,
  });

  beforeEach(() => {
    client.setQueryData(currentUserKeys.me(), { id: ME });
  });

  it('discards the pending follow.set of the blocked user and keeps the ones of the others', async () => {
    jest.mocked(blockUser).mockResolvedValue(undefined);
    await enqueue(ME, follow(OTHER, true));
    await enqueue(ME, follow(THIRD, true));
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(OTHER);
    });

    expect((await list(ME)).map((row) => row.resourceKey)).toEqual([`user:${THIRD}`]);
    await unmount();
  });

  it('refreshes the own public profile, where the number of followed ones is', async () => {
    jest.mocked(blockUser).mockResolvedValue(undefined);
    client.setQueryData(publicUserKeys.one(ME), { id: ME, following_count: 3 });
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(OTHER);
    });

    expect(client.getQueryState(publicUserKeys.one(ME))?.isInvalidated).toBe(true);
    await unmount();
  });

  it('keeps the outbox as it was when blocking fails', async () => {
    jest.mocked(blockUser).mockRejectedValue(new Error('Synthetic API failure'));
    await enqueue(ME, follow(OTHER, true));
    const { result, unmount } = await renderHook(() => useBlockUser(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(OTHER)).rejects.toThrow();
    });

    expect(await list(ME)).toHaveLength(1);
    await unmount();
  });
});
