import { api } from '../../../shared/api/client';
import { withSession } from '../../auth/api/authorized';

/**
 * Tells the server that the session shared the fita `code` (TG-862), so it counts for the
 * sharing fites. The server only counts an unlocked one, once each.
 */
export async function recordAchievementShare(code: string): Promise<void> {
  await withSession((headers) =>
    api.POST('/api/users/me/achievements/{code}/shares', {
      params: { path: { code } },
      headers,
    }),
  );
}
