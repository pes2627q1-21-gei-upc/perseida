import type { QueryClient } from '@tanstack/react-query';

import { queryClient as defaultQueryClient } from '../../shared/api/queryClient';
import { wipeOfflineDb } from '../../shared/offline/db';
import { clearRegisteredDeviceToken } from './deviceToken';
import { clearNoticeDismissed } from './noticeDismissal';
import { clearTokens } from './tokenStorage';

/**
 * Clears the stored device session tokens (both access and refresh tokens)
 * and purges the in-memory TanStack Query cache.
 *
 * Used by logout (useLogout) and by session renewal when encountering
 * a 401 INVALID_SESSION (US #43 tasks #232 & #233).
 */
export async function clearSession(customQueryClient?: QueryClient): Promise<void> {
  // Failing to clear the push markers or the offline database (TG-66, criteri 7) never keeps the
  // session alive.
  await Promise.all([
    clearTokens(),
    clearRegisteredDeviceToken().catch(() => undefined),
    clearNoticeDismissed().catch(() => undefined),
    wipeOfflineDb().catch(() => undefined),
  ]);
  const qc = customQueryClient ?? defaultQueryClient;
  qc.clear();
}
