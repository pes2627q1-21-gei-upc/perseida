import type { components } from '../../../shared/api/schema';

export type ModerationReview = components['schemas']['ModerationReviewResponse'];
export type ModerationReviewPage = components['schemas']['ModerationReviewPageResponse'];
export type ModerationContentKind = components['schemas']['ContentKind'];
export type ReviewDecision = components['schemas']['ReviewDecision'];

export interface ListModerationReviewsParams {
  contentType?: ModerationContentKind;
  cursor?: string;
}

export async function listModerationReviews(
  _params: ListModerationReviewsParams,
): Promise<ModerationReviewPage> {
  throw new Error('Not implemented');
}

export async function resolveModerationReview(
  _reviewId: number,
  _decision: ReviewDecision,
): Promise<void> {
  throw new Error('Not implemented');
}
