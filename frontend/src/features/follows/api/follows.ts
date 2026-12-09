import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';

/** Follows a user (TG-62). Idempotent: already following also resolves. No body. */
export async function followUser(userId: string): Promise<void> {
  await withSession((headers) =>
    api.POST('/api/users/{user_id}/follow', { params: { path: { user_id: userId } }, headers }),
  );
}

/** Stops following a user. Idempotent: not following also resolves. */
export async function unfollowUser(userId: string): Promise<void> {
  await withSession((headers) =>
    api.DELETE('/api/users/{user_id}/follow', { params: { path: { user_id: userId } }, headers }),
  );
}

/** The ids of the users the session user follows. */
export async function getFollowingIds(): Promise<string[]> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/users/me/following/ids', { headers });
    // 2xx without a body: treat as an unusable response, not as a crash.
    if (!data) {
      throw new AppError({
        kind: 'http',
        code: 'INVALID_RESPONSE',
        status: response.status,
        retryable: false,
      });
    }
    return data.ids;
  });
}
