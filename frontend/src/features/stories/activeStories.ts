import type { Story } from './api/stories';

export interface ActiveStory {
  eventId: string;
  story: Story;
}

export function activeStories(stories: ActiveStory[], now = Date.now()): ActiveStory[] {
  return stories
    .filter(({ story }) => Date.parse(story.expires_at) > now)
    .sort(
      (first, second) => Date.parse(second.story.expires_at) - Date.parse(first.story.expires_at),
    );
}
