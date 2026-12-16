import { readValue, writeValue } from './seenStorage';

// Which 24-hour photos each person has opened on this device (TG-68). The server does not know.
// Only the latest ones: older stories have expired, and a SecureStore value must stay small.
const MAX_SEEN = 50;

function keyOf(userId: string): string {
  return `perseida.seenStories.${userId}`;
}

export async function getSeenStories(userId: string): Promise<string[]> {
  try {
    return (await readValue(keyOf(userId)))?.split(',') ?? [];
  } catch {
    return [];
  }
}

/** Adds the story as the latest seen and gives the new list. */
export async function markStorySeen(userId: string, storyId: string): Promise<string[]> {
  const before = await getSeenStories(userId);
  const seen = [...before.filter((id) => id !== storyId), storyId].slice(-MAX_SEEN);
  try {
    await writeValue(keyOf(userId), seen.join(','));
  } catch {
    // The device cannot save it: it still counts as seen while the app is open.
  }
  return seen;
}
