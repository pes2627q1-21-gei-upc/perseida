import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';

export type ModerationReview = components['schemas']['ModerationReviewResponse'];
export type ModerationReviewPage = components['schemas']['ModerationReviewPageResponse'];
export type ModerationContentKind = components['schemas']['ReviewableKind'];
export type ReviewDecision = components['schemas']['ReviewDecision'];

export interface ListModerationReviewsParams {
  /** Every type of content when omitted. */
  contentType?: ModerationContentKind;
  /** `next_cursor` of the previous page. */
  cursor?: string;
}

function invalidResponse(status: number): AppError {
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** One page of the human moderation review queue, oldest first (TG-812). */
export async function listModerationReviews({
  contentType,
  cursor,
}: ListModerationReviewsParams): Promise<ModerationReviewPage> {
  const { data, response } = await api.GET('/api/admin/moderation-reviews', {
    params: { query: { content_type: contentType, cursor } },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

/** Approves or rejects a review item; 409/404 means the row on screen is stale (TG-812). */
export async function resolveModerationReview(
  reviewId: number,
  decision: ReviewDecision,
): Promise<void> {
  await api.PATCH('/api/admin/moderation-reviews/{review_id}', {
    params: { path: { review_id: reviewId } },
    body: { decision },
    headers: await authHeaders(),
  });
}
