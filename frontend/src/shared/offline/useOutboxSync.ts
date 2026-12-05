import { onlineManager } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getSocketState, subscribeToSocketState } from '../realtime/socketClient';
import { drain } from './outbox';
import { useConnectivity } from './useConnectivity';

/**
 * Drains the outbox of the person (TG-66, criteri 3): on start, when the connection comes back
 * and when the app returns to the foreground. Without a session (undefined) it does nothing.
 * The chat sends through the outbox (TG-792): the socket going to open drains it too.
 */
export function useOutboxSync(userId: string | undefined): void {
  const connectivity = useConnectivity();

  useEffect(() => {
    if (userId && connectivity === 'online') drain(userId).catch(() => undefined);
  }, [userId, connectivity]);

  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && onlineManager.isOnline()) drain(userId).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    // Only the change into open drains: the start is covered by the drain on start.
    let wasOpen = getSocketState().status === 'open';
    return subscribeToSocketState(() => {
      const isOpen = getSocketState().status === 'open';
      if (isOpen && !wasOpen) drain(userId).catch(() => undefined);
      wasOpen = isOpen;
    });
  }, [userId]);
}
