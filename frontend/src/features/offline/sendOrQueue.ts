import { onlineManager, type QueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';

import { isAppError } from '../../shared/errors';
import i18n from '../../shared/i18n';
import { enqueue, type OutboxOperation } from '../../shared/offline/outbox';
import { showToast } from '../../shared/ui/Toast';
import type { CurrentUser } from '../auth/api/getCurrentUser';
import { currentUserKeys } from '../auth/hooks/useCurrentUser';

/** The client_id of a new resource: Web Crypto where there is one, the native module otherwise. */
export function newClientId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Crypto.randomUUID();
}

/**
 * A write of the person of the session (TG-66). With connection `send` calls the API; without it,
 * or when the call fails for the network, the operation goes to her outbox and this resolves null.
 * Then the toast says it was saved, unless `toast` is false (the screen says it itself).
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
    return queue(userId);
  }
}
