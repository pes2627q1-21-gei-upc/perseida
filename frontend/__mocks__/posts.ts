// Simulated API responses for the event posts tests (TG-628). Shape of PostResponse.

export const EVENT_ID = '01a1bd9a-0000-7000-8000-000000000001';

export function makePost(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `01a1bd9a-0000-7000-8000-${String(n).padStart(12, '0')}`,
    author: { id: '01a1bd9a-0000-7000-8000-0000000000aa', name: 'Ana' },
    text: `Publicació ${n}`,
    created_at: '2026-11-17T10:00:00Z',
    edited_at: null,
    image_url: null,
    // General feed, likes, and comments (TG-859).
    event: null,
    likes_count: 0,
    liked_by_me: false,
    comments_count: 0,
    moderation_status: 'approved' as const,
    pending_revision: null,
    // Vote for the best photo (TG-67).
    votes_count: 0,
    voted_by_me: false,
    ...overrides,
  };
}
