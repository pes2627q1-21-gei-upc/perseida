import type { AdminUser, AdminUserPage } from '../src/features/admin/api/adminUsers';

/** Synthetic admin user rows (TG-78); no real data. */
export function makeAdminUser(n: number, overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    email: `user${n}@example.test`,
    display_name: `User ${n}`,
    avatar_url: null,
    role: 'user',
    status: 'active',
    created_at: '2026-01-01T10:00:00Z',
    last_login_at: '2026-11-01T10:00:00Z',
    suspension: null,
    ...overrides,
  };
}

export function makeAdminUserPage(
  users: AdminUser[],
  nextCursor: string | null = null,
): AdminUserPage {
  return { items: users, next_cursor: nextCursor };
}
