import { useInfiniteQuery } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { type AdminUserPage, type AdminUsersFilters, listAdminUsers } from '../api/adminUsers';

export const adminUserKeys = {
  all: ['admin', 'users'] as const,
  list: (filters: AdminUsersFilters) => [...adminUserKeys.all, 'list', filters] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Accounts of the panel, one page per cursor; the filters are part of the key. */
export function useAdminUsers(filters: AdminUsersFilters) {
  return useInfiniteQuery<
    AdminUserPage,
    AppError,
    { pages: AdminUserPage[]; pageParams: (string | undefined)[] },
    ReturnType<typeof adminUserKeys.list>,
    string | undefined
  >({
    queryKey: adminUserKeys.list(filters),
    queryFn: ({ pageParam }) => listAdminUsers(filters, pageParam),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: retryOnceIfTransient,
  });
}
