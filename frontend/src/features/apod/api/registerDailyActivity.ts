import { api } from '../../../shared/api/client';
import { withSession } from '../../auth/api/authorized';
import { getTokens } from '../../auth/tokenStorage';

/**
 * Counts today for the streak of the session user (POST /api/streaks/me/activity, idempotent
 * within the day). It goes through `withSession`, so an expired access token is renewed: GET
 * /api/apod alone answers an expired token as anonymous and the day would not count (TG-862).
 *
 * Without a session on the device there is nobody to count it for: it returns false and the
 * API is not called.
 */
export async function registerDailyActivity(): Promise<boolean> {
  if (!(await getTokens())) return false;
  await withSession((headers) => api.POST('/api/streaks/me/activity', { headers }));
  return true;
}
