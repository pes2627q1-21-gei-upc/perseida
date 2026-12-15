import type { Story } from './api/stories';

export interface ActiveStory {
  eventId: string;
  story: Story;
}

export function activeStories(stories: ActiveStory[], now = Date.now()): ActiveStory[] {
  return [];
}
