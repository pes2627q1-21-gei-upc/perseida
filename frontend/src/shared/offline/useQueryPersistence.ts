import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import {
  evictRestored,
  findCachedUserId,
  persistQueries,
  restoreQueries,
} from './queryPersistence';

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
  /** The person whose cache was restored at a cold start, until the session confirms who it is. */
  const restoredFor = useRef<string | null>(null);

  useEffect(() => {
    if (!isReady || userId !== undefined || restoreStarted.current) return;
    restoreStarted.current = true;
    findCachedUserId()
      .then(async (cachedId) => {
        if (!cachedId) return;
        await restoreQueries(queryClient, cachedId);
        restoredFor.current = cachedId;
      })
      .catch(() => undefined);
  }, [isReady, userId, queryClient]);

  useEffect(() => {
    if (!isReady || userId === undefined) return;
    // A session that ended without wiping (no clearSession) leaves the cache of another person:
    // it is evicted before persistQueries would store it as the data of this one (criteri 7).
    if (restoredFor.current !== null && restoredFor.current !== userId) evictRestored(queryClient);
    restoredFor.current = null;
    return persistQueries(queryClient, userId);
  }, [isReady, userId, queryClient]);
}
