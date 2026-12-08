import { useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { getPublicUser, type PublicUser } from '../api/getPublicUser';

export const publicUserKeys = {
  one: (userId: string) => ['profile', 'public', userId] as const,
};

/** Loads the public profile of a user; a 404 (USER_NOT_FOUND) is final, a transient failure is retried once. */
export function usePublicUser(userId: string) {
  return offlineAware(
    useQuery<PublicUser, AppError>({
      queryKey: publicUserKeys.one(userId),
      queryFn: () => getPublicUser(userId),
      enabled: userId !== '',
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
}
