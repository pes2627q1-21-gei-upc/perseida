import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import { getTokens } from '../../auth/tokenStorage';

const MIME_TYPE = 'text/calendar';
const REVOKE_DELAY_MS = 1000;

function invalidResponse(status: number): AppError {
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Web: the browser downloads the .ics through a temporary link. */
function downloadOnWeb(ics: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([ics], { type: `${MIME_TYPE};charset=utf-8` }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Revoked later: some browsers cancel the download if the URL disappears right at the click.
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}

/**
 * Phone: a temporary file in the cache goes to the share sheet and is always removed. Failures of
 * the file system or of the sheet become SHARE_FAILED, never the technical text of the system.
 */
async function shareOnPhone(ics: string, fileName: string): Promise<void> {
  const file = new File(Paths.cache, fileName);
  try {
    file.create({ overwrite: true });
    await file.write(ics);
    if (!(await Sharing.isAvailableAsync())) {
      throw new AppError({ kind: 'http', code: 'SHARING_UNAVAILABLE', retryable: false });
    }
    await Sharing.shareAsync(file.uri, { mimeType: MIME_TYPE, UTI: 'public.calendar-event' });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true });
  } finally {
    if (file.exists) file.delete();
  }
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
  const fileName = `perseida-${eventId}.ics`;
  if (Platform.OS === 'web') downloadOnWeb(data, fileName);
  else await shareOnPhone(data, fileName);
  await recordExport(eventId);
}
