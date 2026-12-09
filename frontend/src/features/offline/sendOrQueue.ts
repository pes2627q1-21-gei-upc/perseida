import { onlineManager, type QueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';

import { isAppError } from '../../shared/errors';
import i18n from '../../shared/i18n';
import { logOfflineError } from '../../shared/offline/logOfflineError';
import { drain, enqueue, type OutboxOperation } from '../../shared/offline/outbox';
import { showToast } from '../../shared/ui/Toast';
import type { CurrentUser } from '../auth/api/getCurrentUser';
import { currentUserKeys } from '../auth/currentUserKeys';

/** The client_id of a new resource (a UUID v4). */
export function newClientId(): string {
  return Crypto.randomUUID();
}

/**
 * A write of the person of the session (TG-66). With connection `send` calls the API; without it,
 * or when the call fails for the network, the operation goes to her outbox and this resolves null.
 * Then the toast says it was saved, unless `toast` is false (the screen says it itself). Queued
 * after a network failure the connection does not change, so nothing else would send it: the
 * outbox is drained at once.
 */
export async function sendOrQueue<T>(
  client: QueryClient,
  operation: OutboxOperation,
  send: () => Promise<T>,
  toast = true,
): Promise<T | null> {
  const userId = client.getQueryData<CurrentUser>(currentUserKeys.me())?.id;
  const queue = async (id: string) => {
    await enqueue(id, operation);
    if (toast) showToast(i18n.t('offline.saved'));
    return null;
  };
  if (userId !== undefined && !onlineManager.isOnline()) return queue(userId);
  try {
    return await send();
  } catch (error) {
    if (userId === undefined || !isAppError(error) || error.kind !== 'network') throw error;
    const queued = await queue(userId);
    // Its failures stay in the outbox, with the status of each entry.
    drain(userId).catch((error: unknown) => logOfflineError('OUTBOX_DRAIN_FAILED', error));
    return queued;
  }
}

/**
 * The onSuccess of a write: `then` (refresh the cache) only when it was sent. Kept in the outbox
 * a refetch would bring the server as it was and undo the change shown at once.
 */
export function whenSent(then: () => unknown) {
  return (result: unknown) => (result === null ? undefined : then());
}
