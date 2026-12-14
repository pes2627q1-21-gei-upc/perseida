import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useSocket } from '../../../shared/realtime';
import { socketAuth } from '../../auth/socketAuth';

/**
 * Reads `queryKey` again when a `frameType` arrives by the private channel of the person, and when
 * the connection opens again, for what arrived meanwhile (TG-65, TG-865). `queryKey` must be
 * stable (a module constant).
 */
export function useLiveInvalidation(frameType: string, queryKey: QueryKey) {
  const client = useQueryClient();
  const { status, subscribePrivate } = useSocket(socketAuth);
  const previousStatus = useRef(status);
  useEffect(
    () =>
      subscribePrivate((frame) => {
        if (frame.type === frameType) void client.invalidateQueries({ queryKey });
      }),
    [client, frameType, queryKey, subscribePrivate],
  );
  useEffect(() => {
    if (status === 'open' && previousStatus.current !== 'open') {
      void client.invalidateQueries({ queryKey });
    }
    previousStatus.current = status;
  }, [client, queryKey, status]);
}
