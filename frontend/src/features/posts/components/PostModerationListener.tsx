import { usePostModerationUpdates } from '../hooks/usePostModerationUpdates';

/**
 * Listens to the verdicts on the posts of the author (TG-81). Its parent mounts it only while one
 * of her posts waits for one, so the sheet of an event does not open the connection for nothing.
 */
export function PostModerationListener({ eventId }: { eventId: string }) {
  usePostModerationUpdates(eventId);
  return null;
}
