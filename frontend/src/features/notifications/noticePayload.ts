import { parseReminderPayload } from './reminderPayload';

/** Where a tap on a push leads. */
export type NoticeRoute =
  | { pathname: '/map'; params: { eventId: string } }
  | { pathname: '/users/[id]'; params: { id: string } }
  | { pathname: '/apod' };

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Reads the `data` of a push the app can open something for (TG-75, TG-892). Anything else (chat
 * pushes, missing or malformed fields) is `null`: the app never trusts the payload of a notification.
 */
export function noticeRoute(data: unknown): NoticeRoute | null {
  const reminder = parseReminderPayload(data);
  if (reminder) return { pathname: '/map', params: { eventId: reminder.eventId } };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { type, user_id: userId, event_id: eventId } = data as Record<string, unknown>;
  if (type === 'new_follower' && isId(userId)) {
    return { pathname: '/users/[id]', params: { id: userId } };
  }
  // The photos of an event are in its sheet, on the map.
  if (type === 'photo_vote' && isId(eventId)) return { pathname: '/map', params: { eventId } };
  if (type === 'daily_image') return { pathname: '/apod' };
  return null;
}
