import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';

const MIME_TYPE = 'text/calendar';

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
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Phone: a temporary file in the cache goes to the share sheet and is always removed. */
async function shareOnPhone(ics: string, fileName: string): Promise<void> {
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  try {
    file.write(ics);
    if (!(await Sharing.isAvailableAsync())) {
      throw new AppError({ kind: 'http', code: 'SHARING_UNAVAILABLE', retryable: false });
    }
    await Sharing.shareAsync(file.uri, { mimeType: MIME_TYPE, UTI: 'public.calendar-event' });
  } finally {
    if (file.exists) file.delete();
  }
}

/**
 * Hands the .ics of an event to the calendar (TG-76): share sheet on the phone, download on
 * the web. The endpoint is public: no session and no calendar permission.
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
}
