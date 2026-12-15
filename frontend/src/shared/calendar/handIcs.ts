import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { AppError } from '../errors';

const MIME_TYPE = 'text/calendar';
const REVOKE_DELAY_MS = 1000;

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

/** Hands an .ics to the calendar: share sheet on the phone, download on the web (TG-76). */
export async function handIcsToCalendar(ics: string, fileName: string): Promise<void> {
  if (Platform.OS === 'web') downloadOnWeb(ics, fileName);
  else await shareOnPhone(ics, fileName);
}
