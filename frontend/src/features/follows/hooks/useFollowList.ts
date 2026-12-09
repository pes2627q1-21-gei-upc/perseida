import { useInfiniteQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { type FollowListItem, type FollowPage, listFollowers, listFollowing } from '../api/follows';
import { type FollowListKind, followKeys } from './followKeys';

export const FOLLOW_PAGE_SIZE = 20;
// Going back to a tab already seen shows what it has, not every loaded page asked again.
const ONE_MINUTE_MS = 60 * 1000;

/**
 * The followers or the followed of a user (TG-62), one page per cursor. Online only: it is not a
 * history to read without connection, so it is not persisted.
 */
export function useFollowList(kind: FollowListKind, userId: string) {
  const list = kind === 'followers' ? listFollowers : listFollowing;
  const result = offlineAware(
    useInfiniteQuery<
      FollowPage,
      AppError,
      { pages: FollowPage[]; pageParams: (string | undefined)[] },
      ReturnType<typeof followKeys.list>,
      string | undefined
    >({
      queryKey: followKeys.list(kind, userId),
      queryFn: ({ pageParam }) => list(userId, { cursor: pageParam, limit: FOLLOW_PAGE_SIZE }),
      initialPageParam: undefined,
      getNextPageParam: (last) => last.next_cursor ?? undefined,
      staleTime: ONE_MINUTE_MS,
      // One retry, and only when the error is transient.
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
  const items: FollowListItem[] = result.data?.pages.flatMap((page) => page.items) ?? [];
  return { ...result, items };
}
