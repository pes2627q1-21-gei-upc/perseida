// TG-62 (PR 3): with the real engine, a refused follow stays failed and the screen is read again.
import { problemResponse } from '../../../__mocks__/apod';
import { queryClient } from '../../shared/api/queryClient';
import { drain, enqueue, list } from '../../shared/offline/outbox';
import { saveTokens } from '../auth/tokenStorage';
import { publicUserKeys } from '../profile/hooks/usePublicUser';
import { registerFollowExecutors } from './outbox';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const USER_ID = '01a19288-a3f6-7576-a37b-8926ca81b9aa';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('follow.set in the engine (TG-62)', () => {
  it('a 422 leaves the row failed with its code and invalidates, to undo the optimistic change', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(problemResponse(422, 'CANNOT_FOLLOW_SELF'));
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    registerFollowExecutors();
    await enqueue('u1', {
      kind: 'follow.set',
      resourceKey: `user:${USER_ID}`,
      payload: { user_id: USER_ID, following: true },
      supersede: true,
    });

    await drain('u1');

    expect(await list('u1')).toEqual([
      expect.objectContaining({ status: 'failed', errorCode: 'CANNOT_FOLLOW_SELF' }),
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['follows', 'me'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: publicUserKeys.one(USER_ID) });
  });
});
