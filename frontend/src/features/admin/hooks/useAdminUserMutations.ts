import { type InfiniteData, useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { type AdminUser, type AdminUserPage, reactivateUser, suspendUser } from '../api/adminUsers';
import { adminUserKeys } from './useAdminUsers';

type ListCache = InfiniteData<AdminUserPage, string | undefined>;
type Snapshot = [readonly unknown[], ListCache | undefined][];

/** Applies `change` to the row of `userId` in every cached list (all filters, all pages). */
function patchRows(
  data: ListCache | undefined,
  userId: string,
  change: (user: AdminUser) => AdminUser,
): ListCache | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((user) => (user.id === userId ? change(user) : user)),
    })),
  };
}

function useOptimisticRows() {
  const queryClient = useQueryClient();

  return {
    // Cancels in-flight fetches, saves the exact caches and patches them at once.
    async apply(userId: string, change: (user: AdminUser) => AdminUser): Promise<Snapshot> {
      await queryClient.cancelQueries({ queryKey: adminUserKeys.all });
      const snapshot = queryClient.getQueriesData<ListCache>({ queryKey: adminUserKeys.all });
      queryClient.setQueriesData<ListCache>({ queryKey: adminUserKeys.all }, (data) =>
        patchRows(data, userId, change),
      );
      return snapshot;
    },
    rollback(snapshot: Snapshot | undefined) {
      snapshot?.forEach(([key, data]) => queryClient.setQueryData(key, data));
    },
    refresh: () => queryClient.invalidateQueries({ queryKey: adminUserKeys.all }),
  };
}

interface Context {
  snapshot: Snapshot;
}

/** Suspends an account: the row changes at once and goes back if the API fails. */
export function useSuspendUser() {
  const rows = useOptimisticRows();
  return useMutation<AdminUser, AppError, { userId: string; reason: string }, Context>({
    mutationFn: ({ userId, reason }) => suspendUser(userId, reason),
    onMutate: async ({ userId, reason }) => ({
      snapshot: await rows.apply(userId, (user) => ({
        ...user,
        status: 'suspended',
        suspension: { reason, at: new Date().toISOString(), by: null, by_display_name: null },
      })),
    }),
    onError: (_error, _variables, context) => rows.rollback(context?.snapshot),
    onSettled: rows.refresh,
  });
}

/** Reactivates an account: the row changes at once and goes back if the API fails. */
export function useReactivateUser() {
  const rows = useOptimisticRows();
  return useMutation<AdminUser, AppError, { userId: string }, Context>({
    mutationFn: ({ userId }) => reactivateUser(userId),
    onMutate: async ({ userId }) => ({
      snapshot: await rows.apply(userId, (user) => ({
        ...user,
        status: 'active',
        suspension: null,
      })),
    }),
    onError: (_error, _variables, context) => rows.rollback(context?.snapshot),
    onSettled: rows.refresh,
  });
}
