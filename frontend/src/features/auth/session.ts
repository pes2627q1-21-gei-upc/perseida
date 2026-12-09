import type { QueryClient } from '@tanstack/react-query';

import { queryClient as defaultQueryClient } from '../../shared/api/queryClient';
import { wipeOfflineDb } from '../../shared/offline/db';
import { logOfflineError } from '../../shared/offline/logOfflineError';
import { clearRegisteredDeviceToken } from './deviceToken';
import { clearNoticeDismissed } from './noticeDismissal';
import { clearTokens } from './tokenStorage';

// A wipe that neither resolves nor fails must not hold the logout: it goes on in the background and
// the marker of a pending wipe makes the next opening of the database repeat it.
const WIPE_TIMEOUT_MS = 3000;

function wipeWithoutBlocking(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      logOfflineError('OFFLINE_WIPE_TIMEOUT', new Error('the wipe did not finish in time'));
      resolve();
    }, WIPE_TIMEOUT_MS);
    wipeOfflineDb()
      .catch((error: unknown) => logOfflineError('OFFLINE_WIPE_FAILED', error))
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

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
    wipeWithoutBlocking(),
  ]);
  const qc = customQueryClient ?? defaultQueryClient;
  qc.clear();
}
