import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { findCachedUserId, persistQueries, restoreQueries } from './queryPersistence';

/**
 * Wires the persisted query cache at start (TG-66 PR 5a, TG-793). On a cold start (session ready,
 * person not known yet) the cache of the first person found is restored, once per mount. Once the
 * person is known, the query cache is persisted for that person; the subscription is replaced when
 * the person changes and stopped on unmount. A failing restore never breaks the app: the cache is
 * an optimisation, so the rejection is swallowed and persisting goes on.
 */
export function useQueryPersistence(isReady: boolean, userId: string | undefined): void {
  const queryClient = useQueryClient();
  const restoreStarted = useRef(false);

  useEffect(() => {
    if (!isReady || userId !== undefined || restoreStarted.current) return;
    restoreStarted.current = true;
    findCachedUserId()
      .then((cachedId) => (cachedId ? restoreQueries(queryClient, cachedId) : undefined))
      .catch(() => undefined);
  }, [isReady, userId, queryClient]);

  useEffect(() => {
    if (!isReady || userId === undefined) return;
    return persistQueries(queryClient, userId);
  }, [isReady, userId, queryClient]);
}
