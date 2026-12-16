import type { components } from '../../../shared/api/schema';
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

export type FollowPage = components['schemas']['FollowPageResponse'];
export type FollowListItem = FollowPage['items'][number];

interface PageOptions {
  cursor?: string;
  limit?: number;
}

// Neither a cursor nor a limit that is not given goes to the query: the server decides.
const pageQuery = ({ cursor, limit }: PageOptions) => ({
  ...(cursor ? { cursor } : {}),
  ...(limit === undefined ? {} : { limit }),
});

/** One page of the followers of a user (TG-62), by cursor. */
export async function listFollowers(
  userId: string,
  options: PageOptions = {},
): Promise<FollowPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/users/{user_id}/followers', {
      params: { path: { user_id: userId }, query: pageQuery(options) },
      headers,
    });
    return requirePage(data, response.status);
  });
}

/** One page of the users a user follows (TG-62), by cursor. */
export async function listFollowing(
  userId: string,
  options: PageOptions = {},
): Promise<FollowPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/users/{user_id}/following', {
      params: { path: { user_id: userId }, query: pageQuery(options) },
      headers,
    });
    return requirePage(data, response.status);
  });
}

// 2xx without a body: treat as an unusable response, not as a crash.
function requirePage(data: FollowPage | undefined, status: number): FollowPage {
  if (!data) {
    throw new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
  }
  return data;
}
