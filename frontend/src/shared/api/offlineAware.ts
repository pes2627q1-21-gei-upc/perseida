import type { FetchStatus } from '@tanstack/react-query';

import { networkError } from '../errors';

// One instance: an effect that depends on the error does not run again on every render.
const OFFLINE = networkError();

/**
 * Without connection TanStack Query pauses a query: with no data it is neither loading nor failed,
 * and a screen would read as empty (TG-66). Then it reads as a network error. With data already
 * loaded the result is left alone.
 */
export function offlineAware<R extends { isPending: boolean; fetchStatus: FetchStatus }>(
  result: R,
): R {
  if (!result.isPending || result.fetchStatus !== 'paused') return result;
  return {
    ...result,
    status: 'error',
    isPending: false,
    isError: true,
    isLoadingError: true,
    error: OFFLINE,
  };
}
