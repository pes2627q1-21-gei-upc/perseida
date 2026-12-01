import { useQuery } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { getPublicUser, type PublicUser } from '../api/getPublicUser';

export const publicUserKeys = {
  one: (userId: string) => ['profile', 'public', userId] as const,
};

export function usePublicUser(_userId: string) {
  return useQuery<PublicUser, AppError>({
    queryKey: publicUserKeys.one(_userId),
    queryFn: async () => {
      throw new Error('not implemented');
    },
  });
}
