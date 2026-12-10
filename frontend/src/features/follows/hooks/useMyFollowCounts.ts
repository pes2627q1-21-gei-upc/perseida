import { skipToken, useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { getPublicUser } from '../../profile/api/getPublicUser';
import { followKeys } from './followKeys';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

export interface FollowCounts {
  followers: number;
  following: number;
}

/**
 * The counters of the session user (TG-62), read in her own public profile and kept apart from the
 * public profiles, which are not persisted. Nothing is asked while she is not known.
 */
export function useMyFollowCounts() {
  const userId = useCurrentUser(false).data?.id;
  return offlineAware(
    useQuery<FollowCounts, AppError>({
      queryKey: followKeys.counts(userId ?? ''),
      // Nothing is asked while she is not known (skipToken also leaves the query disabled).
      queryFn:
        userId === undefined
          ? skipToken
          : async () => {
              const profile = await getPublicUser(userId);
              return { followers: profile.followers_count, following: profile.following_count };
            },
      staleTime: FIVE_MINUTES_MS,
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
}
