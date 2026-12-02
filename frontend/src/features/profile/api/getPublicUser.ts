import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';

export type PublicUser = components['schemas']['PublicUserResponse'];

/**
 * Fetches the public profile of a user (GET /api/users/{user_id}): only the public data.
 * Failures (404 USER_NOT_FOUND, no session...) become AppError via errorMiddleware.
 */
export async function getPublicUser(userId: string): Promise<PublicUser> {
  const { data, response } = await api.GET('/api/users/{user_id}', {
    headers: await authHeaders(),
    params: { path: { user_id: userId } },
  });
  if (!data) {
    throw new AppError({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: response.status,
      retryable: false,
    });
  }
  return data;
}
