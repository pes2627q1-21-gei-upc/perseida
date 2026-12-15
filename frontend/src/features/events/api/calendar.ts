import { api } from '../../../shared/api/client';
import { handIcsToCalendar } from '../../../shared/calendar/handIcs';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import { getTokens } from '../../auth/tokenStorage';

function invalidResponse(status: number): AppError {
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/**
 * With a session, tells the server that the event was exported, so it counts for the fites
 * (TG-862). Counting it is a bonus: a failure here never fails the export.
 */
async function recordExport(eventId: string): Promise<void> {
  try {
    // Reading the session is inside the try too: a keychain failure must not fail the export.
    if (!(await getTokens())) return;
    await withSession((headers) =>
      api.POST('/api/events/{event_id}/calendar-exports', {
        params: { path: { event_id: eventId } },
        headers,
      }),
    );
  } catch {
    // The event is already in the calendar.
  }
}

/**
 * Hands the .ics of an event to the calendar (TG-76): share sheet on the phone, download on
 * the web. The endpoint is public: no session and no calendar permission. Then, with a
 * session, the export is told to the server for the fites (TG-862).
 */
export async function exportEventCalendar(eventId: string): Promise<void> {
  const { data, response } = await api.GET('/api/events/{event_id}/calendar.ics', {
    params: { path: { event_id: eventId } },
    parseAs: 'text',
  });
  if (typeof data !== 'string') throw invalidResponse(response.status);
  await handIcsToCalendar(data, `perseida-${eventId}.ics`);
  await recordExport(eventId);
}
