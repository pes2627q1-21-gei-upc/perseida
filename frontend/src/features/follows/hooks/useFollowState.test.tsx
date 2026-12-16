/**
 * TG-62 (PR 3): follow and unfollow with the optimistic change, the outbox and the undo. The API is
 * simulated at the `fetch` level by a server that REMEMBERS who is followed (TG-666): when a
 * mutation asks again for a query, it gets what the earlier requests left, not a fixed answer.
 * The engine is the real one, on the SQLite of Node; the client is the one of the app because the
 * engine reads again what it sent through it.
 */
import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import { queryClient as client } from '../../../shared/api/queryClient';
import { errorMessage } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { wipeOfflineDb } from '../../../shared/offline/db';
import * as outbox from '../../../shared/offline/outbox';
import { drain, enqueue, list } from '../../../shared/offline/outbox';
import { showToast } from '../../../shared/ui/Toast';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { publicUserKeys } from '../../profile/hooks/usePublicUser';
import type { PublicUser } from '../../profile/api/getPublicUser';
import { registerFollowExecutors } from '../outbox';
import { useFollowState } from './useFollowState';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../../shared/ui/Toast', () => ({
  ...jest.requireActual('../../../shared/ui/Toast'),
  showToast: jest.fn(),
}));

const ME = mockUserProfile.id;
const MARTA = { id: mockPublicUser.id, displayName: 'Marta Vidal' };
const JORDI = { id: '01a19288-a3f6-7576-a37b-8926ca81b9bb', displayName: 'Jordi Puig' };
const IDS = ['follows', 'me', 'ids'];
// The counters are kept per person: another account on the same device never reads them.
const COUNTS = ['follows', 'me', 'counts', ME];

// The simulated server: who the session follows, and the writes held until the test lets them go.
let followed: Set<string>;
let holdWrites: boolean;
// With it a write takes effect when the test lets it go, not when it arrives: a server that
// processes two requests in the order they finish, which may be the reverse of the order sent.
let lateWrites: boolean;
let held: (() => void)[];
let failWrite: ((method: string, userId: string) => Response | Error | undefined) | undefined;
let fetchSpy: jest.SpyInstance;
// The reads of the outbox that the hooks make, to count them and to wait for them to end.
let outboxReads: jest.SpyInstance[];

function profileOf(id: string): PublicUser {
  return {
    ...mockPublicUser,
    id,
    followers_count: 3 + (followed.has(id) ? 1 : 0),
    following_count: id === ME ? followed.size : 2,
    is_following: followed.has(id),
  };
}

function installServer() {
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const request = input as Request;
    const { pathname } = new URL(request.url);
    if (pathname === '/api/users/me/following/ids') return jsonResponse({ ids: [...followed] });
    const match = /^\/api\/users\/([^/]+)(\/follow)?$/.exec(pathname);
    if (match?.[2]) {
      const userId = match[1]!;
      const failure = failWrite?.(request.method, userId);
      if (failure instanceof Error) throw failure;
      if (failure) return failure;
      // It takes effect on arrival (or, with `lateWrites`, when it is let go); the answer may be held.
      const takeEffect = () => {
        if (request.method === 'POST') followed.add(userId);
        else followed.delete(userId);
      };
      if (!lateWrites) takeEffect();
      if (holdWrites) await new Promise<void>((resolve) => held.push(resolve));
      if (lateWrites) takeEffect();
      return new Response(null, { status: 204 });
    }
    if (match) return jsonResponse(profileOf(match[1]!));
    throw new Error(`unexpected request ${request.method} ${pathname}`);
  });
}

const readsCount = () => outboxReads.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
/** Waits for the reads of the outbox made so far to end, and for the repaint they cause. */
const readsSettled = () =>
  act(async () => {
    await Promise.all(outboxReads.flatMap((spy) => spy.mock.results.map((r) => r.value)));
  });

const writes = () =>
  fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => request.method !== 'GET')
    .map((request) => `${request.method} ${new URL(request.url).pathname.split('/')[3]}`);

const idsInCache = () => client.getQueryData<string[]>(IDS);
const countsInCache = () => client.getQueryData<{ followers: number; following: number }>(COUNTS);
const profileInCache = (id: string) => client.getQueryData<PublicUser>(publicUserKeys.one(id));

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function seed(initial: string[] = []) {
  followed = new Set(initial);
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(IDS, initial);
  client.setQueryData(COUNTS, { followers: 5, following: initial.length });
  client.setQueryData(publicUserKeys.one(MARTA.id), profileOf(MARTA.id));
}

beforeEach(async () => {
  holdWrites = false;
  lateWrites = false;
  held = [];
  failWrite = undefined;
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  installServer();
  registerFollowExecutors();
  outboxReads = [jest.spyOn(outbox, 'listByResource'), jest.spyOn(outbox, 'listWaiting')];
});

afterEach(async () => {
  onlineManager.setOnline(true);
  await wipeOfflineDb();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('useFollowState when the followed ones cannot be read (TG-62)', () => {
  const IDS_PATH = '/api/users/me/following/ids';

  it('says it is unavailable (not unknown for ever), and reads again on retry', async () => {
    client.setQueryData(currentUserKeys.me(), mockUserProfile);
    followed = new Set();
    let failIds = true;
    const server = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) =>
      failIds && new URL((input as Request).url).pathname === IDS_PATH
        ? problemResponse(403, 'FORBIDDEN')
        : server(input, init),
    );

    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await waitFor(() => expect(result.current.isUnavailable).toBe(true));
    expect(result.current.isFollowing).toBeUndefined();

    failIds = false;
    await act(async () => result.current.retry());

    await waitFor(() => expect(result.current.isUnavailable).toBe(false));
    expect(result.current.isFollowing).toBe(false);
  });

  it('is not unavailable while the followed ones are known or still loading', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    expect(result.current.isUnavailable).toBe(false);

    client.clear();
    client.setQueryData(currentUserKeys.me(), mockUserProfile);
    fetchSpy.mockImplementation(() => new Promise<Response>(() => undefined));
    const { result: loading } = await renderHook(() => useFollowState(MARTA), { wrapper });
    expect(loading.current.isUnavailable).toBe(false);
  });
});

describe('useFollowState online (TG-62, criteris 1 i 2)', () => {
  it('starts not following, and following when the id is among the followed ones', async () => {
    seed([JORDI.id]);

    const { result: marta } = await renderHook(() => useFollowState(MARTA), { wrapper });
    const { result: jordi } = await renderHook(() => useFollowState(JORDI), { wrapper });

    expect(marta.current).toMatchObject({ isFollowing: false, isPending: false, isBusy: false });
    expect(jordi.current.isFollowing).toBe(true);
  });

  it('is undefined while the followed ones are not known', async () => {
    client.setQueryData(currentUserKeys.me(), mockUserProfile);
    followed = new Set();
    holdWrites = false;
    fetchSpy.mockImplementation(() => new Promise<Response>(() => undefined));

    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    expect(result.current.isFollowing).toBeUndefined();
  });

  it('follows: the ids, the own counters and the public profile change at once, and then the server is read again', async () => {
    seed();
    holdWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(writes()).toEqual(['POST ' + MARTA.id]));
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    await waitFor(() => expect(result.current.isBusy).toBe(true));
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(countsInCache()).toEqual({ followers: 5, following: 1 });
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: true, followers_count: 4 });

    await act(async () => held.splice(0).forEach((release) => release()));

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    await waitFor(() =>
      expect(result.current).toMatchObject({ isFollowing: true, isPending: false }),
    );
    expect(await list(ME)).toEqual([]);
    // Read again from the server, which remembers the follow.
    await waitFor(() => expect(client.getQueryState(IDS)?.isInvalidated).toBe(false));
    expect(idsInCache()).toEqual([MARTA.id]);
  });

  it('unfollows: it takes the id out, one less followed and one less follower', async () => {
    seed([MARTA.id]);
    holdWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(writes()).toEqual(['DELETE ' + MARTA.id]));
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
    expect(idsInCache()).toEqual([]);
    expect(countsInCache()).toEqual({ followers: 5, following: 0 });
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: false, followers_count: 3 });
    await act(async () => held.splice(0).forEach((release) => release()));
    await waitFor(() => expect(result.current.isBusy).toBe(false));
  });

  it('does not invent the public profile of a user that is not in the cache', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState(JORDI), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(client.getQueryData(publicUserKeys.one(JORDI.id))).toBeUndefined();
  });

  it('queues nothing when the API answers', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(await list(ME)).toEqual([]);
  });
});

describe('useFollowState when the server refuses (TG-62, criteri 1: se desfà amb un missatge clar)', () => {
  it.each([
    [422, 'CANNOT_FOLLOW_SELF'],
    [404, 'USER_NOT_FOUND'],
  ])(
    'a %i (%s) undoes the change everywhere and shows the message of the code',
    async (status, code) => {
      seed();
      failWrite = () => problemResponse(status, code);
      const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

      await act(async () => result.current.toggle());

      await waitFor(() => expect(result.current.isBusy).toBe(false));
      await waitFor(() => expect(result.current.isFollowing).toBe(false));
      expect(idsInCache()).toEqual([]);
      expect(countsInCache()).toEqual({ followers: 5, following: 0 });
      expect(profileInCache(MARTA.id)).toMatchObject({ is_following: false, followers_count: 3 });
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(errorMessage(i18n.t, code, false));
      expect(await list(ME)).toEqual([]);
    },
  );

  it('undoes only the toggle that failed, not another one done meanwhile', async () => {
    seed();
    failWrite = (_method, userId) =>
      userId === MARTA.id ? problemResponse(404, 'USER_NOT_FOUND') : undefined;
    const { result } = await renderHook(
      () => ({ marta: useFollowState(MARTA), jordi: useFollowState(JORDI) }),
      { wrapper },
    );

    await act(async () => {
      result.current.marta.toggle();
      result.current.jordi.toggle();
    });

    await waitFor(() =>
      expect(result.current.marta.isBusy || result.current.jordi.isBusy).toBe(false),
    );
    await waitFor(() => expect(result.current.marta.isFollowing).toBe(false));
    await waitFor(() => expect(result.current.jordi.isFollowing).toBe(true));
    expect(idsInCache()).toEqual([JORDI.id]);
    expect(countsInCache()).toEqual({ followers: 5, following: 1 });
  });
});

describe('useFollowState without connection (TG-62, criteri 3: la cua)', () => {
  it('queues a follow.set, keeps the optimistic change and says it is pending', async () => {
    seed();
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isPending).toBe(true));
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(writes()).toEqual([]);
    expect(await list(ME)).toEqual([
      expect.objectContaining({
        kind: 'follow.set',
        resourceKey: `user:${MARTA.id}`,
        status: 'pending',
        payload: { user_id: MARTA.id, following: true, display_name: 'Marta Vidal' },
      }),
    ]);
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(countsInCache()).toEqual({ followers: 5, following: 1 });
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: true, followers_count: 4 });
  });

  it('five taps leave one row, and when the connection is back the server ends as the last tap', async () => {
    seed();
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    for (let tap = 0; tap < 5; tap += 1) {
      await act(async () => result.current.toggle());
      await waitFor(() => expect(result.current.isBusy).toBe(false));
    }

    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(await list(ME)).toHaveLength(1);
    expect(writes()).toEqual([]);

    onlineManager.setOnline(true);
    await act(async () => drain(ME));

    expect(writes()).toEqual(['POST ' + MARTA.id]);
    expect(followed.has(MARTA.id)).toBe(true);
    await waitFor(() => expect(result.current.isPending).toBe(false));
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(await list(ME)).toEqual([]);
  });

  it('an even number of taps ends not following, and the server is not left following', async () => {
    seed();
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    for (let tap = 0; tap < 4; tap += 1) {
      await act(async () => result.current.toggle());
      await waitFor(() => expect(result.current.isBusy).toBe(false));
    }
    onlineManager.setOnline(true);
    await act(async () => drain(ME));

    expect(followed.has(MARTA.id)).toBe(false);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
    expect(writes()).toEqual(['DELETE ' + MARTA.id]);
  });

  it('a network failure with connection also queues it and does not undo the change', async () => {
    seed();
    failWrite = () => new TypeError('Network request failed');
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    // The server would answer «not followed»: a read again here would undo the change.
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(await list(ME)).toHaveLength(1);
    expect(showToast).not.toHaveBeenCalledWith(errorMessage(i18n.t, 'NETWORK_ERROR', true));
  });

  it('is pending after a restart: the row was already in the outbox', async () => {
    seed();
    await enqueue(ME, {
      kind: 'follow.set',
      resourceKey: `user:${MARTA.id}`,
      payload: { user_id: MARTA.id, following: true },
      supersede: true,
    });

    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await waitFor(() => expect(result.current.isPending).toBe(true));
    const { result: other } = await renderHook(() => useFollowState(JORDI), { wrapper });

    // Not a wait on the initial value: first the read of the outbox has ended, then it says false.
    expect(readsCount()).toBeGreaterThan(0);
    await readsSettled();
    expect(other.current.isPending).toBe(false);
    expect(result.current.isPending).toBe(true);
  });
});

describe('useFollowState with a request in flight (TG-62)', () => {
  it('following while an unfollow is on its way sends both in order and ends following', async () => {
    seed([MARTA.id]);
    holdWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());
    await waitFor(() => expect(writes()).toEqual(['DELETE ' + MARTA.id]));
    await act(async () => result.current.toggle());
    await waitFor(() => expect(result.current.isFollowing).toBe(true));

    // The first one ends; the second goes out after it, in order (the requests are serialised).
    const idReads = () =>
      fetchSpy.mock.calls.filter(
        ([input]) => new URL((input as Request).url).pathname === '/api/users/me/following/ids',
      ).length;
    const readsBefore = idReads();
    await act(async () => held.shift()!());
    await waitFor(() => expect(writes()).toEqual(['DELETE ' + MARTA.id, 'POST ' + MARTA.id]));
    // The first one is over (only the second is left in flight) and it read nothing again.
    await waitFor(() => expect(client.isMutating()).toBe(1));
    await act(async () => undefined);
    expect(client.getQueryState(IDS)?.isInvalidated).toBe(false);
    expect(idReads()).toBe(readsBefore);
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(idsInCache()).toEqual([MARTA.id]);

    await act(async () => held.splice(0).forEach((release) => release()));
    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(followed.has(MARTA.id)).toBe(true);
    await waitFor(() => expect(idsInCache()).toEqual([MARTA.id]));
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
  });
});

describe('useFollowState with quick taps with connection (TG-62, one request at a time per user)', () => {
  it('does not send the second request until the first ends, even if the server would reorder them', async () => {
    seed();
    holdWrites = true;
    lateWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    // Two taps in the same tick: follow, then unfollow. The change is on screen at once.
    await act(async () => {
      result.current.toggle();
      result.current.toggle();
    });
    await waitFor(() => expect(writes()).toEqual(['POST ' + MARTA.id]));
    expect(idsInCache()).toEqual([]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    // The unfollow waits for the follow: only one request is on its way.
    expect(writes()).toEqual(['POST ' + MARTA.id]);
    expect(held).toHaveLength(1);

    // The server answers in the reverse order of the requests it holds, if it can.
    for (let round = 0; round < 5 && (held.length > 0 || result.current.isBusy); round += 1) {
      await act(async () =>
        held
          .splice(0)
          .reverse()
          .forEach((release) => release()),
      );
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    }

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(writes()).toEqual(['POST ' + MARTA.id, 'DELETE ' + MARTA.id]);
    expect(followed.has(MARTA.id)).toBe(false);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
  });

  it('the taps of different users do not wait for each other', async () => {
    seed();
    holdWrites = true;
    const { result } = await renderHook(
      () => ({ marta: useFollowState(MARTA), jordi: useFollowState(JORDI) }),
      { wrapper },
    );

    await act(async () => {
      result.current.marta.toggle();
      result.current.jordi.toggle();
    });

    await waitFor(() =>
      expect(writes().sort()).toEqual(['POST ' + MARTA.id, 'POST ' + JORDI.id].sort()),
    );
    await act(async () => held.splice(0).forEach((release) => release()));
    await waitFor(() =>
      expect(result.current.marta.isBusy || result.current.jordi.isBusy).toBe(false),
    );
  });
});

describe('useFollowState with the own user (TG-62)', () => {
  it('has no state and toggle does nothing', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState({ id: ME, displayName: 'Àlex' }), {
      wrapper,
    });

    await act(async () => result.current.toggle());

    expect(result.current.isFollowing).toBeUndefined();
    expect(result.current.isBusy).toBe(false);
    expect(writes()).toEqual([]);
    expect(await list(ME)).toEqual([]);
    expect(idsInCache()).toEqual([]);
    expect(countsInCache()).toEqual({ followers: 5, following: 0 });
  });
});

describe('useFollowState reads again after an online change (TG-62, PR 3)', () => {
  const stateOf = (key: readonly unknown[]) => client.getQueryState(key);

  it.each([
    ['follow', [] as string[], true],
    ['unfollow', [MARTA.id], false],
  ])(
    'after an online %s it invalidates the follows, the public profile and the achievements',
    async (_name, initial, following) => {
      seed(initial);
      client.setQueryData(achievementKeys.mine(), []);
      const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
      expect(stateOf(publicUserKeys.one(MARTA.id))?.isInvalidated).toBe(false);
      expect(stateOf(achievementKeys.mine())?.isInvalidated).toBe(false);

      await act(async () => result.current.toggle());

      await waitFor(() => expect(result.current.isBusy).toBe(false));
      await waitFor(() => expect(result.current.isFollowing).toBe(following));
      await waitFor(() => expect(stateOf(publicUserKeys.one(MARTA.id))?.isInvalidated).toBe(true));
      expect(stateOf(achievementKeys.mine())?.isInvalidated).toBe(true);
    },
  );

  it.each([
    ['follow', [] as string[], true],
    ['unfollow', [MARTA.id], false],
  ])(
    'after an online %s it invalidates the lists of followers and followed of any user (TG-62 fix 9)',
    async (_name, initial, following) => {
      seed(initial);
      client.setQueryData(['follows', 'list', 'followers', MARTA.id], {
        pages: [],
        pageParams: [],
      });
      client.setQueryData(['follows', 'list', 'following', ME], { pages: [], pageParams: [] });
      const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
      expect(stateOf(['follows', 'list', 'followers', MARTA.id])?.isInvalidated).toBe(false);

      await act(async () => result.current.toggle());

      await waitFor(() => expect(result.current.isBusy).toBe(false));
      await waitFor(() => expect(result.current.isFollowing).toBe(following));
      await waitFor(() =>
        expect(stateOf(['follows', 'list', 'followers', MARTA.id])?.isInvalidated).toBe(true),
      );
      expect(stateOf(['follows', 'list', 'following', ME])?.isInvalidated).toBe(true);
    },
  );

  it('does not invalidate them when the change is queued: the engine does it when it drains', async () => {
    seed();
    client.setQueryData(achievementKeys.mine(), []);
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isPending).toBe(true));
    await act(async () => undefined);
    expect(stateOf(publicUserKeys.one(MARTA.id))?.isInvalidated).toBe(false);
    expect(stateOf(achievementKeys.mine())?.isInvalidated).toBe(false);
  });
});

describe('useFollowState with two taps in the same tick (TG-62, regression guard)', () => {
  it('the second starts from the optimistic state of the first, and the last intent wins', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    // No repaint between them: the hook must read the cache, not the last render.
    await act(async () => {
      result.current.toggle();
      result.current.toggle();
    });

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(writes()).toEqual(['POST ' + MARTA.id, 'DELETE ' + MARTA.id]);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
    expect(followed.has(MARTA.id)).toBe(false);
  });
});

describe('useFollowState with a read in flight (TG-62, regression guard)', () => {
  // A read of the ids and of the public profile that started before the tap, and that the test
  // lets arrive (with the state the server had before the change) when it wants.
  function startReads(oldIds: string[], oldProfile: PublicUser) {
    let arrive!: () => void;
    const arrival = new Promise<void>((resolve) => (arrive = resolve));
    const reads = [
      client
        .fetchQuery({ queryKey: IDS, queryFn: () => arrival.then(() => oldIds), staleTime: 0 })
        .catch(() => undefined),
      client
        .fetchQuery({
          queryKey: publicUserKeys.one(MARTA.id),
          queryFn: () => arrival.then(() => oldProfile),
          staleTime: 0,
        })
        .catch(() => undefined),
    ];
    return { arrive, settled: () => Promise.all(reads) };
  }
  const fetchStatusOf = (key: readonly unknown[]) => client.getQueryState(key)?.fetchStatus;
  const statusOf = (key: readonly unknown[]) => client.getQueryState(key)?.status;

  it('the tap keeps the change, cancels the read without an error, and the old answer does not undo it', async () => {
    seed();
    // The write is held, so the read that the end of the change starts does not hide the cancelled one.
    holdWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    const reads = startReads([], profileOf(MARTA.id));
    await waitFor(() => expect(fetchStatusOf(IDS)).toBe('fetching'));
    await waitFor(() => expect(fetchStatusOf(publicUserKeys.one(MARTA.id))).toBe('fetching'));

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isFollowing).toBe(true));
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: true, followers_count: 4 });
    // Cancelled: no longer in flight, and not left in error.
    await waitFor(() => expect(fetchStatusOf(IDS)).not.toBe('fetching'));
    expect(fetchStatusOf(IDS)).toBe('idle');
    expect(statusOf(IDS)).toBe('success');
    await waitFor(() => expect(fetchStatusOf(publicUserKeys.one(MARTA.id))).toBe('idle'));
    expect(statusOf(publicUserKeys.one(MARTA.id))).toBe('success');

    // The old read arrives late: it must not bring the old state back.
    await act(async () => {
      reads.arrive();
      await reads.settled();
    });
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: true, followers_count: 4 });
    await act(async () => held.splice(0).forEach((release) => release()));
    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(idsInCache()).toEqual([MARTA.id]);
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: true, followers_count: 4 });
    await waitFor(() => expect(result.current.isFollowing).toBe(true));
  });

  it('two taps in the same tick with the read in flight start from the optimistic state, and the last wins', async () => {
    seed();
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    const reads = startReads([], profileOf(MARTA.id));
    await waitFor(() => expect(fetchStatusOf(IDS)).toBe('fetching'));

    await act(async () => {
      result.current.toggle();
      result.current.toggle();
    });
    await act(async () => {
      reads.arrive();
      await reads.settled();
    });

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(writes()).toEqual(['POST ' + MARTA.id, 'DELETE ' + MARTA.id]);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
    expect(idsInCache()).toEqual([]);
    expect(profileInCache(MARTA.id)).toMatchObject({ is_following: false, followers_count: 3 });
    expect(followed.has(MARTA.id)).toBe(false);
  });
});

describe('useFollowState with a follow.set already waiting (TG-62, «the last one wins» with connection)', () => {
  const networkDown = (method: string) =>
    method === 'POST' ? new TypeError('Network request failed') : undefined;

  it('an unfollow online goes behind a follow that waits in backoff: the server does not end following', async () => {
    seed();
    failWrite = networkDown;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    // The follow fails for the network: it is queued, and its drain fails too (backoff, one attempt).
    await act(async () => result.current.toggle());
    await waitFor(() => expect(result.current.isBusy).toBe(false));
    await waitFor(async () =>
      expect(await list(ME)).toEqual([
        expect.objectContaining({ status: 'pending', attempts: expect.any(Number) }),
      ]),
    );
    expect((await list(ME))[0]!.attempts).toBeGreaterThan(0);
    // The network is back, but the follow still waits in the outbox.
    failWrite = undefined;

    await act(async () => result.current.toggle());
    await waitFor(() => expect(result.current.isBusy).toBe(false));
    await act(async () => drain(ME));

    // The unfollow must not overtake the follow: the last write on the server is the unfollow.
    const sent = writes();
    expect(sent[sent.length - 1]).toBe('DELETE ' + MARTA.id);
    expect(followed.has(MARTA.id)).toBe(false);
    expect(await list(ME)).toEqual([]);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
  });

  it('with a pending row the tap is queued (the outbox keeps the order) and not sent straight', async () => {
    seed();
    failWrite = networkDown;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    await act(async () => result.current.toggle());
    await waitFor(() => expect(result.current.isBusy).toBe(false));
    await waitFor(async () => expect(await list(ME)).toHaveLength(1));
    // The server is not reachable for writes any more: a direct send would fail and show a toast.
    failWrite = () => new TypeError('Network request failed');
    const before = writes().filter((write) => write.startsWith('DELETE')).length;

    await act(async () => result.current.toggle());
    await waitFor(() => expect(result.current.isBusy).toBe(false));

    // No DELETE went out straight: it is a row behind the follow, whatever the drain did.
    expect(writes().filter((write) => write.startsWith('DELETE')).length).toBe(before);
    expect((await list(ME)).map((row) => row.payload.following)).toContain(false);
  });

  it('a follow.set that failed for good does not hold the next tap: it is sent straight', async () => {
    seed();
    await enqueue(ME, {
      kind: 'follow.set',
      resourceKey: `user:${MARTA.id}`,
      payload: { user_id: MARTA.id, following: true },
      supersede: true,
    });
    failWrite = (method) =>
      method === 'POST' ? problemResponse(404, 'USER_NOT_FOUND') : undefined;
    await drain(ME);
    expect(await list(ME)).toEqual([expect.objectContaining({ status: 'failed' })]);
    failWrite = undefined;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect(writes()).toEqual(['POST ' + MARTA.id, 'POST ' + MARTA.id]);
    expect(followed.has(MARTA.id)).toBe(true);
    // Only the failed row is left: the tap went straight, it was not queued.
    expect(await list(ME)).toEqual([expect.objectContaining({ status: 'failed' })]);
  });
});

describe('useFollowState with two taps in the same tick without connection (TG-62, concurrent enqueue)', () => {
  it('leaves a single row, the last intent, and the server ends as it when the connection is back', async () => {
    seed();
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    // No repaint, no wait between them: both reach the outbox at the same time.
    await act(async () => {
      result.current.toggle();
      result.current.toggle();
    });
    await waitFor(() => expect(result.current.isBusy).toBe(false));

    const rows = await list(ME);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.following).toBe(false);
    onlineManager.setOnline(true);
    await act(async () => drain(ME));
    expect(followed.has(MARTA.id)).toBe(false);
    expect(await list(ME)).toEqual([]);
  });

  it('three taps in the same tick leave a single row that follows', async () => {
    seed();
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

    await act(async () => {
      result.current.toggle();
      result.current.toggle();
      result.current.toggle();
    });
    await waitFor(() => expect(result.current.isBusy).toBe(false));

    const rows = await list(ME);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.following).toBe(true);
  });
});

describe('useFollowState when the server is read while a change waits in the outbox (TG-62)', () => {
  const queued = (following: boolean) => ({
    kind: 'follow.set',
    resourceKey: `user:${MARTA.id}`,
    payload: { user_id: MARTA.id, following },
    supersede: true,
  });

  it.each([
    ['follow', [] as string[], true],
    ['unfollow', [MARTA.id], false],
  ])(
    'a read after a queued %s keeps it: the server has not heard of it yet',
    async (_name, initial, following) => {
      seed(initial);
      await enqueue(ME, queued(following));
      const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });

      await act(async () => {
        await client.refetchQueries({ queryKey: IDS });
      });

      await waitFor(() => expect(result.current.isFollowing).toBe(following));
      expect(result.current.isPending).toBe(true);
      expect(idsInCache()?.includes(MARTA.id)).toBe(following);
    },
  );

  it('the next tap after that read goes against what is shown: it replaces the queued change', async () => {
    seed();
    await enqueue(ME, queued(true));
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    await act(async () => {
      await client.refetchQueries({ queryKey: IDS });
    });
    await waitFor(() => expect(result.current.isFollowing).toBe(true));

    await act(async () => result.current.toggle());

    await waitFor(() => expect(result.current.isBusy).toBe(false));
    expect((await list(ME)).map((row) => row.payload.following)).toEqual([false]);
    await waitFor(() => expect(result.current.isFollowing).toBe(false));
  });
});

describe('useFollowState reads the outbox once for all the hooks (TG-62)', () => {
  const U3 = { id: '01a19288-a3f6-7576-a37b-8926ca81b9cc', displayName: 'Anna' };
  const U4 = { id: '01a19288-a3f6-7576-a37b-8926ca81b9dd', displayName: 'Pau' };

  it('a change of the outbox makes at most one read, however many buttons are on the screen', async () => {
    seed();
    const { result } = await renderHook(
      () => ({
        marta: useFollowState(MARTA),
        jordi: useFollowState(JORDI),
        u3: useFollowState(U3),
        u4: useFollowState(U4),
      }),
      { wrapper },
    );
    await readsSettled();
    outboxReads.forEach((spy) => spy.mockClear());

    await act(async () => {
      await enqueue(ME, {
        kind: 'follow.set',
        resourceKey: `user:${MARTA.id}`,
        payload: { user_id: MARTA.id, following: true },
        supersede: true,
      });
    });
    await readsSettled();

    await waitFor(() => expect(result.current.marta.isPending).toBe(true));
    expect(
      [result.current.jordi, result.current.u3, result.current.u4].map((h) => h.isPending),
    ).toEqual([false, false, false]);
    expect(readsCount()).toBeLessThanOrEqual(1);
  });

  it('is not pending any more when the session user is not known', async () => {
    seed();
    await enqueue(ME, {
      kind: 'follow.set',
      resourceKey: `user:${MARTA.id}`,
      payload: { user_id: MARTA.id, following: true },
      supersede: true,
    });
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(true));

    // The session ends (her profile leaves the cache): what was pending is not hers to show.
    await act(async () => {
      await client.resetQueries({ queryKey: currentUserKeys.me() });
    });

    await waitFor(() => expect(result.current.isPending).toBe(false));
  });
});

describe('useFollowState with changes over different users at once (TG-62, the mutation key is per user)', () => {
  const stateOf = (key: readonly unknown[]) => client.getQueryState(key);
  const idReads = () =>
    fetchSpy.mock.calls.filter(
      ([input]) => new URL((input as Request).url).pathname === '/api/users/me/following/ids',
    ).length;

  it('the profile of a user is read again when his change ends, even if the change of another user is still on its way; the own follows and the achievements wait for the last one', async () => {
    seed();
    client.setQueryData(publicUserKeys.one(JORDI.id), profileOf(JORDI.id));
    client.setQueryData(achievementKeys.mine(), []);
    holdWrites = true;
    const { result } = await renderHook(
      () => ({ marta: useFollowState(MARTA), jordi: useFollowState(JORDI) }),
      { wrapper },
    );
    await act(async () => {
      result.current.marta.toggle();
      result.current.jordi.toggle();
    });
    await waitFor(() => expect(held).toHaveLength(2));
    const readsBefore = idReads();

    // Marta's write ends (the first one sent); Jordi's is still on its way.
    await act(async () => held.shift()!());

    await waitFor(() => expect(stateOf(publicUserKeys.one(MARTA.id))?.isInvalidated).toBe(true));
    expect(stateOf(publicUserKeys.one(JORDI.id))?.isInvalidated).toBe(false);
    expect(stateOf(achievementKeys.mine())?.isInvalidated).toBe(false);
    expect(idReads()).toBe(readsBefore);

    // Jordi's ends: it was the last one of all, so the own follows and the achievements are read again.
    await act(async () => held.splice(0).forEach((release) => release()));
    await waitFor(() => expect(client.isMutating()).toBe(0));
    await waitFor(() => expect(idReads()).toBeGreaterThan(readsBefore));
    expect(stateOf(publicUserKeys.one(JORDI.id))?.isInvalidated).toBe(true);
    expect(stateOf(achievementKeys.mine())?.isInvalidated).toBe(true);
  });

  it('a mutation of the same user still in flight keeps the profile of that user from being read yet', async () => {
    seed([MARTA.id]);
    holdWrites = true;
    const { result } = await renderHook(() => useFollowState(MARTA), { wrapper });
    await act(async () => result.current.toggle());
    await waitFor(() => expect(held).toHaveLength(1));
    await act(async () => result.current.toggle());

    await act(async () => held.shift()!());
    await waitFor(() => expect(held).toHaveLength(1));
    await waitFor(() => expect(client.isMutating()).toBe(1));

    expect(stateOf(publicUserKeys.one(MARTA.id))?.isInvalidated).toBe(false);
  });
});
