import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import type { ClassifiedEvent } from '../classifyEvents';
import { eventKeys } from './useEvents';

export function useOpenEvent() {
  const client = useQueryClient();
  const router = useRouter();
  return useCallback(
    (event: ClassifiedEvent) => {
      client.setQueryData(eventKeys.summary(event.id), event);
      router.push(`/events/summary/${event.id}`);
    },
    [client, router],
  );
}
