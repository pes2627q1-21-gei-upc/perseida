import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Changes cached data without calling it a read from the server: the query keeps the time it was
 * read, which is what «Actualitzat el…» shows (TG-66, criteri 6).
 */
export function patchQueryData<T>(
  client: QueryClient,
  queryKey: QueryKey,
  change: (data: T | undefined) => T | undefined,
): void {
  client.setQueryData<T>(queryKey, change, {
    updatedAt: client.getQueryState(queryKey)?.dataUpdatedAt,
  });
}
