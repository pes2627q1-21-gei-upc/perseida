import { onlineManager } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { queryClient } from '../api/queryClient';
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

  // Whether the connection dropped and everything is still to be read again.
  const wasOffline = useRef(false);

  useEffect(() => {
    if (connectivity === 'offline') {
      wasOffline.current = true;
      return;
    }
    const sent = (userId ? drain(userId) : Promise.resolve()).catch(() => undefined);
    if (!wasOffline.current) return;
    wasOffline.current = false;
    // Back online everything is read again, also what is still fresh (criteri 6). After the
    // queue, so the changes waiting in it are not shown as undone meanwhile.
    void sent.then(() => queryClient.invalidateQueries());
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
