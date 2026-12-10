import { useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { getFollowingIds } from '../api/follows';
import { followKeys } from './followKeys';
import { overlayWaitingFollows } from './followOverlay';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

/**
 * The ids of the users the session user follows (TG-62). Persisted, so a button can say «Follow» or
 * «Unfollow» without connection; a change of the person is kept in the outbox and in this list, and
 * a read of the server does not undo what still waits there.
 */
export function useFollowingIds() {
  const meId = useCurrentUser(false).data?.id;
  return offlineAware(
    useQuery<string[], AppError>({
      queryKey: followKeys.ids(),
      queryFn: async () => {
        const ids = await getFollowingIds();
        return meId ? overlayWaitingFollows(meId, ids) : ids;
      },
      staleTime: FIVE_MINUTES_MS,
      // One retry, and only when the error is transient (network, 408, 429, 5xx).
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
}
