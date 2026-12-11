import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getSeenStories, markStorySeen } from '../seenStories';
import { storyKeys } from './useStories';

/**
 * The stories this person has opened on this device. `seen` is undefined until it is read, so
 * that no story is drawn as new before knowing. Without a person there is nothing to read.
 */
export function useSeenStories(userId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = storyKeys.seen(userId);
  const query = useQuery({
    queryKey,
    queryFn: () => getSeenStories(userId as string),
    enabled: userId !== undefined,
  });

  const markSeen = async (storyId: string) => {
    if (userId === undefined) return;
    queryClient.setQueryData(queryKey, await markStorySeen(userId, storyId));
  };

  return { seen: query.data && new Set(query.data), markSeen };
}
