import { makeStory, STORY_EVENT_ID } from '../../../__mocks__/stories';
import { activeStories } from './activeStories';

describe('activeStories (TG-948 criterion 5)', () => {
  it('excludes stories that have expired at or before the current time', () => {
    const now = Date.parse('2026-12-15T19:00:00Z');
    const items = [
      { eventId: STORY_EVENT_ID, story: makeStory(1, { expires_at: '2026-12-15T18:59:59Z' }) },
      { eventId: STORY_EVENT_ID, story: makeStory(2, { expires_at: '2026-12-15T19:00:00Z' }) },
      { eventId: STORY_EVENT_ID, story: makeStory(3, { expires_at: '2026-12-15T19:00:01Z' }) },
    ];

    expect(activeStories(items, now).map(({ story }) => story.id)).toEqual([items[2]!.story.id]);
  });

  it('orders active stories by most recent expiry first across events', () => {
    const now = Date.parse('2026-12-15T19:00:00Z');
    const items = [
      { eventId: 'event-1', story: makeStory(1, { expires_at: '2026-12-15T20:00:00Z' }) },
      { eventId: 'event-2', story: makeStory(2, { expires_at: '2026-12-15T22:00:00Z' }) },
    ];

    expect(activeStories(items, now).map(({ story }) => story.id)).toEqual([
      items[1]!.story.id,
      items[0]!.story.id,
    ]);
  });
});
