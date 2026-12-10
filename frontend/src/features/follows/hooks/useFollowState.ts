import {
  onlineManager,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { patchQueryData } from '../../../shared/api/patchQueryData';
import { AppError, errorMessage } from '../../../shared/errors';
import { logOfflineError } from '../../../shared/offline/logOfflineError';
import { drain, enqueue, listByResource } from '../../../shared/offline/outbox';
import { showToast } from '../../../shared/ui/Toast';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import type { CurrentUser } from '../../auth/api/getCurrentUser';
import { currentUserKeys } from '../../auth/currentUserKeys';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { sendOrQueue } from '../../offline/sendOrQueue';
import type { PublicUser } from '../../profile/api/getPublicUser';
import { publicUserKeys } from '../../profile/hooks/usePublicUser';
import { followUser, unfollowUser } from '../api/follows';
import { FOLLOW_KIND } from './followOverlay';
import { followKeys } from './followKeys';
import { useFollowingIds } from './useFollowingIds';
import type { FollowCounts } from './useMyFollowCounts';
import { usePendingFollowIds } from './usePendingFollowIds';

export interface FollowTarget {
  id: string;
  displayName: string;
}

interface FollowChange {
  user: FollowTarget;
  /** The state wanted: follow (true) or stop following (false). */
  following: boolean;
}

const KIND = FOLLOW_KIND;
/** Per user, so the changes over one user can be told from the rest; without id it is the prefix of all. */
const toggleKey = (userId?: string) =>
  userId === undefined
    ? [...followKeys.mine(), 'toggle']
    : [...followKeys.mine(), 'toggle', userId];

/** Follow (true) or unfollow (false) in the ids, the own counters and the public profile. */
function apply(
  client: ReturnType<typeof useQueryClient>,
  meId: string | undefined,
  { user, following }: FollowChange,
) {
  const step = following ? 1 : -1;
  patchQueryData<string[]>(
    client,
    followKeys.ids(),
    (ids) =>
      ids &&
      (following
        ? [...ids.filter((id) => id !== user.id), user.id]
        : ids.filter((id) => id !== user.id)),
  );
  if (meId) {
    patchQueryData<FollowCounts>(
      client,
      followKeys.counts(meId),
      (counts) => counts && { ...counts, following: counts.following + step },
    );
  }
  patchQueryData<PublicUser>(
    client,
    publicUserKeys.one(user.id),
    (profile) =>
      profile && {
        ...profile,
        is_following: following,
        followers_count: profile.followers_count + step,
      },
  );
}

/** The follows or unfollows over the user that wait or are on their way in the outbox (not failed). */
async function waitingChanges(meId: string, userId: string) {
  const rows = await listByResource(meId, `user:${userId}`, KIND);
  return rows.filter((row) => row.status !== 'failed');
}

/**
 * Whether the session user follows `user`, and how to change it (TG-62). The change shows at once
 * (optimistic) and goes back, with the message of its error code, if the server refuses it. Without
 * connection it goes to the outbox, where only the last intent over each user is kept.
 * `isFollowing` is undefined while it is not known, and for the session user herself. `isUnavailable`
 * tells that it could not be read (and `retry` reads it again), as opposed to still loading.
 */
export function useFollowState(user: FollowTarget) {
  const client = useQueryClient();
  const { t } = useTranslation();
  const meId = useCurrentUser(false).data?.id;
  const followingIds = useFollowingIds();
  const ids = followingIds.data;
  const isSelf = user.id === meId;
  const isFollowing = isSelf || ids === undefined ? undefined : ids.includes(user.id);

  const mutation = useMutation<void | null, AppError, FollowChange>({
    mutationKey: toggleKey(user.id),
    // One request at a time over each user, in the order of the taps: with two in parallel the
    // server may end in the first one. onMutate does not wait for the scope, so the change is still
    // shown at once. Scopes need TanStack Query 5.104.2 (pinned); the test «does not send the second
    // request until the first ends» covers it.
    scope: { id: `follow:${user.id}` },
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: async ({ user: target, following }) => {
      const operation = {
        kind: KIND,
        resourceKey: `user:${target.id}`,
        payload: { user_id: target.id, following, display_name: target.displayName },
        supersede: true,
      };
      const userId = client.getQueryData<CurrentUser>(currentUserKeys.me())?.id;
      // A change over this user that has not ended (e.g. in backoff) goes first: sent straight, this
      // one would be overtaken by it when the outbox is drained, and the last intent would not win.
      const waiting = userId === undefined ? [] : await waitingChanges(userId, target.id);
      if (userId !== undefined && waiting.length > 0) {
        await enqueue(userId, operation);
        // One that was tried is waiting for its backoff: it goes out now, and this behind it. An
        // untried one is the business of the drain already running or of the next sync.
        if (onlineManager.isOnline() && waiting.some((row) => row.attempts > 0)) {
          drain(userId).catch((error: unknown) => logOfflineError('OUTBOX_DRAIN_FAILED', error));
        }
        return null;
      }
      return sendOrQueue(client, operation, () =>
        following ? followUser(target.id) : unfollowUser(target.id),
      );
    },
    onMutate: async (change) => {
      // First, before any await: a second tap in the same tick reads the change from the cache.
      apply(client, meId, change);
      // A read in flight would overwrite the change when it arrives. Cancelling it goes back to the
      // state it had when last written (the change, as setQueryData is what wrote it), not to the one
      // the read started from.
      await Promise.all(
        [followKeys.mine(), publicUserKeys.one(change.user.id)].map((queryKey) =>
          client.cancelQueries({ queryKey }),
        ),
      );
    },
    // Undo only this change, on the data as it is now: another one may still be in flight.
    onError: (error, { user: target, following }) => {
      apply(client, meId, { user: target, following: !following });
      showToast(
        error instanceof AppError
          ? errorMessage(t, error.code, error.retryable)
          : t('errors.INTERNAL_ERROR'),
      );
    },
    // Kept in the outbox (null), a read would bring the server as it was and undo the change. The
    // profile of the user is read again when the last change over him ends; the own follows and the
    // achievements when the last of all ends: a read in between would undo the ones still in flight.
    onSettled: async (result, _error, { user: target }) => {
      if (result === null) return;
      const reads: Promise<void>[] = [];
      if (client.isMutating({ mutationKey: toggleKey(target.id) }) === 1) {
        reads.push(client.invalidateQueries({ queryKey: publicUserKeys.one(target.id) }));
      }
      if (client.isMutating({ mutationKey: toggleKey() }) === 1) {
        reads.push(
          client.invalidateQueries({ queryKey: followKeys.mine() }),
          client.invalidateQueries({ queryKey: followKeys.lists() }),
          client.invalidateQueries({ queryKey: achievementKeys.mine() }),
        );
      }
      await Promise.all(reads);
    },
  });

  const busyIds = useMutationState({
    filters: { mutationKey: toggleKey(), status: 'pending' },
    select: (mutation) => (mutation.state.variables as FollowChange).user.id,
  });

  // A row of the outbox for this user that waits or is on its way; the failed ones do not count.
  const isPending = usePendingFollowIds(meId).has(user.id);

  // Read from the cache, not from the last render: a second tap may come before it is painted.
  const toggle = () => {
    const current = client.getQueryData<string[]>(followKeys.ids());
    if (isSelf || current === undefined) return;
    mutation.mutate({ user, following: !current.includes(user.id) });
  };

  // The list failed and there is none to show: the button must not wait for ever, it says so and
  // lets the person read it again.
  const isUnavailable = !isSelf && followingIds.isError && ids === undefined;
  const retry = () => void followingIds.refetch();

  return {
    isFollowing,
    isPending,
    isUnavailable,
    retry,
    isBusy: busyIds.includes(user.id),
    toggle,
  };
}
