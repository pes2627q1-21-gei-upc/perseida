import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';

export type AdminUser = components['schemas']['AdminUserResponse'];
export type AdminUserPage = components['schemas']['AdminUserListResponse'];
export type AdminUserRole = components['schemas']['Role'];
export type AdminUserStatus = components['schemas']['AccountStatus'];

export interface AdminUsersFilters {
  q?: string;
  status?: AdminUserStatus;
  role?: AdminUserRole;
}

function invalidResponse(status: number): AppError {
  // A 2xx without a body: an unusable response, not a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Only the filters that carry a value go to the query (no empty or undefined keys). */
function buildQuery(filters: AdminUsersFilters, cursor?: string) {
  return {
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.role ? { role: filters.role } : {}),
    ...(cursor ? { cursor } : {}),
  };
}

/** One page of accounts (GET /api/admin/users). `cursor` is the `next_cursor` of the previous page. */
export async function listAdminUsers(
  filters: AdminUsersFilters,
  cursor?: string,
): Promise<AdminUserPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/admin/users', {
      params: { query: buildQuery(filters, cursor) },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Suspends an account; the reason goes as typed, the server validates it. */
export async function suspendUser(userId: string, reason: string): Promise<AdminUser> {
  return withSession(async (headers) => {
    const { data, response } = await api.PUT('/api/admin/users/{user_id}/suspension', {
      params: { path: { user_id: userId } },
      body: { reason },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Lifts the suspension of an account. */
export async function reactivateUser(userId: string): Promise<AdminUser> {
  return withSession(async (headers) => {
    const { data, response } = await api.DELETE('/api/admin/users/{user_id}/suspension', {
      params: { path: { user_id: userId } },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
