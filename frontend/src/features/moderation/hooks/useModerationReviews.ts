import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import {
  listModerationReviews,
  type ModerationContentKind,
  type ModerationReviewPage,
  resolveModerationReview,
  type ReviewDecision,
} from '../api/moderationReviews';

export const moderationReviewKeys = {
  all: ['moderation-reviews'] as const,
  queue: (contentType: ModerationContentKind | undefined) =>
    [...moderationReviewKeys.all, 'queue', contentType ?? 'all'] as const,
};

function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Human moderation review queue, oldest first, one page per cursor (TG-812). Online only. */
export function useModerationReviews({ contentType }: { contentType?: ModerationContentKind }) {
  return useInfiniteQuery<
    ModerationReviewPage,
    AppError,
    { pages: ModerationReviewPage[]; pageParams: (string | undefined)[] },
    ReturnType<typeof moderationReviewKeys.queue>,
    string | undefined
  >({
    queryKey: moderationReviewKeys.queue(contentType),
    queryFn: ({ pageParam }) => listModerationReviews({ contentType, cursor: pageParam }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: retryOnceIfTransient,
  });
}

/**
 * Resolves a moderation review; always refetches the queue afterwards so stale rows disappear
 * even after a 409 or 404.
 */
export function useResolveModerationReview() {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, { reviewId: number; decision: ReviewDecision }>({
    mutationFn: ({ reviewId, decision }) => resolveModerationReview(reviewId, decision),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: moderationReviewKeys.all });
    },
  });
}
