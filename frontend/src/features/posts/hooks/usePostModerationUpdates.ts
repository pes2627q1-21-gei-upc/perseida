import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useSocket } from '../../../shared/realtime';
import { socketAuth } from '../../auth/socketAuth';
import { moderationStatusUpdate } from '../../chat/moderationStatus';
import { postKeys } from './usePosts';

/**
 * The verdict on a post of the user arrives by her private channel (TG-81): the posts of the
 * event are read again, so she sees its new status.
 */
export function usePostModerationUpdates(eventId: string) {
  const queryClient = useQueryClient();
  const { subscribePrivate } = useSocket(socketAuth);
  useEffect(
    () =>
      subscribePrivate((frame) => {
        if (moderationStatusUpdate(frame)?.content_type !== 'post') return;
        void queryClient.invalidateQueries({ queryKey: postKeys.list(eventId) });
      }),
    [eventId, queryClient, subscribePrivate],
  );
}
