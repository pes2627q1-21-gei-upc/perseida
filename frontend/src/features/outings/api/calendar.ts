import { api } from '../../../shared/api/client';
import { handIcsToCalendar } from '../../../shared/calendar/handIcs';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';

/** Hands the .ics of an outing to the calendar (TG-868), as the one of an event. */
export async function exportOutingCalendar(outingId: string): Promise<void> {
  const ics = await withSession(async (headers) => {
    const { data, response } = await api.GET('/api/outings/{outing_id}/calendar.ics', {
      params: { path: { outing_id: outingId } },
      headers,
      parseAs: 'text',
    });
    if (typeof data !== 'string') {
      throw new AppError({
        kind: 'http',
        code: 'INVALID_RESPONSE',
        status: response.status,
        retryable: false,
      });
    }
    return data;
  });
  await handIcsToCalendar(ics, `perseida-${outingId}.ics`);
}
