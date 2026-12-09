import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { patchQueryData } from '../../../shared/api/patchQueryData';
import { AppError, errorMessage } from '../../../shared/errors';
import { listByResource, subscribe } from '../../../shared/offline/outbox';
import { showToast } from '../../../shared/ui/Toast';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { sendOrQueue } from '../../offline/sendOrQueue';
import type { PublicUser } from '../../profile/api/getPublicUser';
import { publicUserKeys } from '../../profile/hooks/usePublicUser';
import { followUser, unfollowUser } from '../api/follows';
import { followKeys } from './followKeys';
import { useFollowingIds } from './useFollowingIds';
import type { FollowCounts } from './useMyFollowCounts';

export interface FollowTarget {
  id: string;
  displayName: string;
}

interface FollowChange {
  user: FollowTarget;
  /** The state wanted: follow (true) or stop following (false). */
  following: boolean;
}

const KIND = 'follow.set';
const toggleKey = () => [...followKeys.mine(), 'toggle'];

/** Follow (true) or unfollow (false) in the ids, the own counters and the public profile. */
function apply(client: ReturnType<typeof useQueryClient>, { user, following }: FollowChange) {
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
  patchQueryData<FollowCounts>(
    client,
    followKeys.counts(),
    (counts) => counts && { ...counts, following: counts.following + step },
  );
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

/**
 * Whether the session user follows `user`, and how to change it (TG-62). The change shows at once
 * (optimistic) and goes back, with the message of its error code, if the server refuses it. Without
 * connection it goes to the outbox, where only the last intent over each user is kept.
 * `isFollowing` is undefined while it is not known, and for the session user herself.
 */
export function useFollowState(user: FollowTarget) {
  const client = useQueryClient();
  const { t } = useTranslation();
  const meId = useCurrentUser(false).data?.id;
  const ids = useFollowingIds().data;
  const isSelf = user.id === meId;
  const isFollowing = isSelf || ids === undefined ? undefined : ids.includes(user.id);

  const mutation = useMutation<void | null, AppError, FollowChange>({
    mutationKey: toggleKey(),
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: ({ user: target, following }) =>
      sendOrQueue(
        client,
        {
          kind: KIND,
          resourceKey: `user:${target.id}`,
          payload: { user_id: target.id, following, display_name: target.displayName },
          supersede: true,
        },
        () => (following ? followUser(target.id) : unfollowUser(target.id)),
      ),
    onMutate: async (change) => {
      const keys = [followKeys.mine(), publicUserKeys.one(change.user.id)];
      // A read in flight would overwrite the change when it arrives, and cancelling it goes back to
      // the data it started from: so it is cancelled first. Without one, nothing is awaited and the
      // change is in the cache before a second tap in the same tick reads it.
      if (keys.some((queryKey) => client.isFetching({ queryKey }) > 0)) {
        await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
      }
      apply(client, change);
    },
    // Undo only this change, on the data as it is now: another one may still be in flight.
    onError: (error, { user: target, following }) => {
      apply(client, { user: target, following: !following });
      showToast(
        error instanceof AppError
          ? errorMessage(t, error.code, error.retryable)
          : t('errors.INTERNAL_ERROR'),
      );
    },
    // Only when the last change ends: a read in between would undo the ones still in flight. Kept in
    // the outbox (null), a read would bring the server as it was and undo the change.
    onSettled: async (result, _error, { user: target }) => {
      if (result === null || client.isMutating({ mutationKey: toggleKey() }) !== 1) return;
      // The follow changes the profile of the other user and may unlock achievements.
      await Promise.all([
        client.invalidateQueries({ queryKey: followKeys.mine() }),
        client.invalidateQueries({ queryKey: publicUserKeys.one(target.id) }),
        client.invalidateQueries({ queryKey: achievementKeys.mine() }),
      ]);
    },
  });

  const busyIds = useMutationState({
    filters: { mutationKey: toggleKey(), status: 'pending' },
    select: (mutation) => (mutation.state.variables as FollowChange).user.id,
  });

  // A row of the outbox for this user that waits or is on its way; the failed ones do not count.
  const [isPending, setIsPending] = useState(false);
  useEffect(() => {
    if (!meId) return;
    let latest = 0;
    const read = () => {
      const current = ++latest;
      listByResource(meId, `user:${user.id}`, KIND)
        .then((rows) => {
          if (current === latest) setIsPending(rows.some((row) => row.status !== 'failed'));
        })
        .catch(() => undefined);
    };
    read();
    return subscribe(read);
  }, [meId, user.id]);

  // Read from the cache, not from the last render: a second tap may come before it is painted.
  const toggle = () => {
    const current = client.getQueryData<string[]>(followKeys.ids());
    if (isSelf || current === undefined) return;
    mutation.mutate({ user, following: !current.includes(user.id) });
  };

  return { isFollowing, isPending, isBusy: busyIds.includes(user.id), toggle };
}
