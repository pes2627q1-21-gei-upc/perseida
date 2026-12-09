import { onlineManager } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { logOfflineError } from './logOfflineError';
import { drain } from './outbox';
import { useConnectivity } from './useConnectivity';

/**
 * Drains the outbox of the person (TG-66, criteri 3): on start, when the connection comes back
 * and when the app returns to the foreground. Without a session (undefined) it does nothing.
 */
function drainLogged(userId: string): void {
  drain(userId).catch((error: unknown) => logOfflineError('OUTBOX_DRAIN_FAILED', error));
}

export function useOutboxSync(userId: string | undefined): void {
  const connectivity = useConnectivity();

  useEffect(() => {
    if (userId && connectivity === 'online') drainLogged(userId);
  }, [userId, connectivity]);

  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && onlineManager.isOnline()) drainLogged(userId);
    });
    return () => subscription.remove();
  }, [userId]);
}
