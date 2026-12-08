import {
  type InfiniteData,
  type QueryClient,
  type UseInfiniteQueryResult,
  useInfiniteQuery,
  useQueries,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';

import { offlineAware } from '../../../shared/api/offlineAware';
import { patchQueryData } from '../../../shared/api/patchQueryData';
import type { AppError } from '../../../shared/errors';
import { chatKeys } from '../../chat/hooks/useChat';
import { newClientId, sendOrQueue, whenSent } from '../../offline/sendOrQueue';
import {
  createOuting,
  deleteOuting,
  getOuting,
  joinOuting,
  leaveOuting,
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
  return offlineAware(
    useInfiniteQuery<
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
    }),
  );
}

/** Chains the next pages until there are none (the map shows every outing). A failed page stops the chain. */
export function useLoadAllPages(query: UseInfiniteQueryResult<unknown, AppError>) {
  const { data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
    // `data` is a dependency: a page can arrive without `hasNextPage` or `isFetching` changing.
  }, [data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
}

/**
 * The outings with these ids, each read by its own detail (the cache of useOuting): only the
 * ones that could be read are returned, in the order of the ids. Nothing is asked for with no ids.
 */
export function useOutingsById(ids: string[]): Outing[] {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: outingKeys.detail(id),
      queryFn: () => getOuting(id),
      retry: retryOnceIfTransient,
    })),
    combine: (results) => results.flatMap((result) => (result.data ? [result.data] : [])),
  });
}

/** `enabled` is false when the id is not the one of an outing (e.g. the room of an event). */
export function useOuting(id: string, enabled = true) {
  return offlineAware(
    useQuery<Outing, AppError>({
      queryKey: outingKeys.detail(id),
      queryFn: () => getOuting(id),
      enabled,
      retry: retryOnceIfTransient,
    }),
  );
}

/** After any change, every list and detail is stale: they are read again when shown. */
function useRefreshOutings() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: outingKeys.all });
}

/** The outing is no longer shown: out of its detail and of every list (TG-66, deleted offline). */
function forgetOuting(client: QueryClient, id: string) {
  client.removeQueries({ queryKey: outingKeys.detail(id), exact: true });
  for (const [queryKey] of client.getQueriesData({ queryKey: [...outingKeys.all, 'list'] })) {
    patchQueryData<InfiniteData<OutingPage>>(
      client,
      queryKey,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            outings: page.outings.filter((outing) => outing.id !== id),
          })),
        },
    );
  }
}

/**
 * The writes go to the API with connection and to the outbox without it (TG-66): then they
 * resolve null. The client_id makes a create sent twice (a retry) create it only once.
 */
export function useCreateOuting() {
  const client = useQueryClient();
  const refresh = useRefreshOutings();
  return useMutation<Outing | null, AppError, OutingDraft>({
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: (draft) => {
      const clientId = newClientId();
      const payload = { ...draft, client_id: clientId };
      return sendOrQueue(
        client,
        { kind: 'outing.create', resourceKey: clientId, payload, idempotencyKey: clientId },
        () => createOuting(payload),
      );
    },
    onSuccess: whenSent(refresh),
  });
}

/** Kept offline, the changes show in the detail at once. */
export function useUpdateOuting(id: string) {
  const client = useQueryClient();
  const refresh = useRefreshOutings();
  return useMutation<Outing | null, AppError, OutingChanges>({
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: async (changes) => {
      const payload = { ...changes, client_updated_at: new Date().toISOString() };
      const updated = await sendOrQueue(
        client,
        { kind: 'outing.update', resourceKey: id, payload },
        () => updateOuting(id, payload),
      );
      if (updated === null) {
        patchQueryData<Outing>(
          client,
          outingKeys.detail(id),
          (outing) => outing && { ...outing, ...changes },
        );
      }
      return updated;
    },
    onSuccess: whenSent(refresh),
  });
}

/** Kept offline, the outing goes out of its detail and the lists at once. */
export function useDeleteOuting() {
  const client = useQueryClient();
  const refresh = useRefreshOutings();
  return useMutation<void | null, AppError, string>({
    // Also offline: then it goes to the outbox instead of waiting paused.
    networkMode: 'always',
    mutationFn: async (id) => {
      const clientUpdatedAt = new Date().toISOString();
      const deleted = await sendOrQueue(
        client,
        { kind: 'outing.delete', resourceKey: id, payload: { client_updated_at: clientUpdatedAt } },
        () => deleteOuting(id, clientUpdatedAt),
      );
      if (deleted === null) forgetOuting(client, id);
      return deleted;
    },
    onSuccess: whenSent(refresh),
  });
}

/**
 * Taking part in an outing changes who can be in its chat: the outings and the list of chat
 * rooms (the room of the outing is there or not) are read again.
 */
function useRefreshAfterMembership() {
  const queryClient = useQueryClient();
  const refresh = useRefreshOutings();
  return async () => {
    await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: chatKeys.rooms })]);
  };
}

export function useJoinOuting(id: string) {
  const refresh = useRefreshAfterMembership();
  return useMutation<void, AppError, void>({
    mutationFn: () => joinOuting(id),
    onSuccess: refresh,
  });
}

/** Leaving also forgets the room and the history of the chat that was open: they are not hers. */
export function useLeaveOuting(id: string) {
  const queryClient = useQueryClient();
  const refresh = useRefreshAfterMembership();
  return useMutation<void, AppError, void>({
    mutationFn: () => leaveOuting(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: chatKeys.room(id) });
      queryClient.removeQueries({ queryKey: chatKeys.messages(id) });
      return refresh();
    },
  });
}
