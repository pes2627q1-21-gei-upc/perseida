import type {
  ModerationReview,
  ModerationReviewPage,
} from '../src/features/moderation/api/moderationReviews';

const CONTENT_ID_PREFIX = '00000000-0000-4000-8000-0000000000';
const AUTHOR_ID_PREFIX = '00000000-0000-4000-9000-0000000000';

/** Synthetic moderation review item for tests (TG-812). */
export function makeModerationReview(
  index: number,
  overrides: Partial<ModerationReview> = {},
): ModerationReview {
  const padded = String(index).padStart(2, '0');
  return {
    id: index,
    content_type: 'post',
    content_id: `${CONTENT_ID_PREFIX}${padded}`,
    version: 1,
    text: `Contingut en revisió ${index}`,
    category: 'toxicity',
    author: {
      id: `${AUTHOR_ID_PREFIX}${padded}`,
      display_name: `Autora ${index}`,
    },
    flagged_at: `2026-12-10T10:${padded}:00Z`,
    is_edit: false,
    image_url: null,
    ...overrides,
  };
}

/** One page of moderation reviews. */
export function makeModerationReviewPage(
  items: ModerationReview[],
  nextCursor: string | null = null,
): ModerationReviewPage {
  return { items, next_cursor: nextCursor };
}
