import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';

export type NotificationPreferences = components['schemas']['NotificationPreferenceResponse'];
export type NotificationPreferencesUpdate = components['schemas']['NotificationPreferenceUpdate'];

const PATH = '/api/users/me/notification-preferences';

function invalidResponse(status: number): AppError {
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Private to the user: `withSession` sends the session and renews it once after a 401. */
export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET(PATH, { headers });
    // 2xx without a body: treat as an unusable response, not as a crash.
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Replaces the preferences; resolves with what the API stored. */
export async function saveNotificationPreferences(
  body: NotificationPreferencesUpdate,
): Promise<NotificationPreferences> {
  return withSession(async (headers) => {
    const { data, response } = await api.PUT(PATH, { body, headers });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
