import type { components } from '../src/shared/api/schema';

type Story = components['schemas']['StoryResponse'];

export const STORY_EVENT_ID = '01a1bd9a-0000-7000-8000-0000000000e1';

/** The story number `n`, approved, published at noon and gone 24 hours later. */
export function makeStory(n: number, over: Partial<Story> = {}): Story {
  return {
    id: `01a1bd9a-0000-7000-8000-${String(n).padStart(12, '0')}`,
    image_url: `/media/stories/photo-${n}.jpg`,
    author: { id: '01a1bd9a-0000-7000-8000-0000000000a1', name: 'Laia' },
    created_at: '2026-12-08T12:00:00Z',
    expires_at: '2026-12-09T12:00:00Z',
    status: 'approved',
    ...over,
  };
}
