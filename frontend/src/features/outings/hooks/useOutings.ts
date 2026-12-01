import {
  type UseInfiniteQueryResult,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';

import type { AppError } from '../../../shared/errors';
import {
  createOuting,
  deleteOuting,
  getOuting,
  listOutings,
  type Outing,
  type OutingChanges,
  type OutingDraft,
  type OutingFilter,
  type OutingPage,
  updateOuting,
} from '../api/outings';

export const outingKeys = {
  all: ['outings'] as const,
  list: (filter: OutingFilter) => [...outingKeys.all, 'list', filter] as const,
  detail: (id: string) => [...outingKeys.all, 'detail', id] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** The future outings of the filter, one page per cursor (TG-644). Online only. */
export function useOutings(filter: OutingFilter) {
  return useInfiniteQuery<
    OutingPage,
    AppError,
    { pages: OutingPage[]; pageParams: (string | undefined)[] },
    ReturnType<typeof outingKeys.list>,
    string | undefined
  >({
    queryKey: outingKeys.list(filter),
    queryFn: ({ pageParam }) => listOutings(filter, pageParam),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: retryOnceIfTransient,
  });
}

/** Chains the next pages until there are none (the map shows every outing). A failed page stops the chain. */
export function useLoadAllPages(query: UseInfiniteQueryResult<unknown, AppError>) {
  const { data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
    // `data` is a dependency: a page can arrive without `hasNextPage` or `isFetching` changing.
  }, [data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
}

/** `enabled` is false when the id is not the one of an outing (e.g. the room of an event). */
export function useOuting(id: string, enabled = true) {
  return useQuery<Outing, AppError>({
    queryKey: outingKeys.detail(id),
    queryFn: () => getOuting(id),
    enabled,
    retry: retryOnceIfTransient,
  });
}

/** After any change, every list and detail is stale: they are read again when shown. */
function useRefreshOutings() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: outingKeys.all });
}

export function useCreateOuting() {
  const refresh = useRefreshOutings();
  return useMutation<Outing, AppError, OutingDraft>({
    mutationFn: createOuting,
    onSuccess: refresh,
  });
}

export function useUpdateOuting(id: string) {
  const refresh = useRefreshOutings();
  return useMutation<Outing, AppError, OutingChanges>({
    mutationFn: (changes) => updateOuting(id, changes),
    onSuccess: refresh,
  });
}

export function useDeleteOuting() {
  const refresh = useRefreshOutings();
  return useMutation<void, AppError, string>({
    mutationFn: deleteOuting,
    onSuccess: refresh,
  });
}
