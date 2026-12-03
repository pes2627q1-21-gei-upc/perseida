/** What a tap on an event reminder needs: the event to open (TG-75). */
export type ReminderPayload = { eventId: string };

/**
 * Reads the `data` of a push as the backend sends an event reminder
 * (`type: 'event_reminder'`, `event_id`, ...). Anything else (chat pushes, missing or malformed
 * fields) is `null`: the app never trusts the payload of a notification.
 */
export function parseReminderPayload(data: unknown): ReminderPayload | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { type, event_id: eventId } = data as Record<string, unknown>;
  if (type !== 'event_reminder') return null;
  if (typeof eventId !== 'string' || eventId === '') return null;
  return { eventId };
}
