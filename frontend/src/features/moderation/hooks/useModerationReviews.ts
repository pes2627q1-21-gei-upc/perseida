import type { UseInfiniteQueryResult, UseMutationResult } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import type {
  ModerationContentKind,
  ModerationReviewPage,
  ReviewDecision,
} from '../api/moderationReviews';

export const moderationReviewKeys = {
  all: ['moderation-reviews'] as const,
  queue: (contentType: ModerationContentKind | undefined) =>
    [...moderationReviewKeys.all, 'queue', contentType ?? 'all'] as const,
};

export function useModerationReviews(_filters: {
  contentType?: ModerationContentKind;
}): UseInfiniteQueryResult<
  { pages: ModerationReviewPage[]; pageParams: (string | undefined)[] },
  AppError
> {
  throw new Error('Not implemented');
}

export function useResolveModerationReview(): UseMutationResult<
  void,
  AppError,
  { reviewId: number; decision: ReviewDecision }
> {
  throw new Error('Not implemented');
}
